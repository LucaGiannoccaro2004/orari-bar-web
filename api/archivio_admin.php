<?php
require_once 'config.php';
$p  = require_auth();
$db = get_db();

if (!is_admin($p)) json_error(403, 'Solo admin può accedere');
if (method() !== 'GET') json_error(405, 'Metodo non supportato');

$today = date('Y-m-d');

// ── Past confirmed runs ────────────────────────────────────────────────────────
$sr = $db->query(
    "SELECT run_id, week_start, week_end
     FROM schedule_runs
     WHERE status = 'confermato' AND week_end < '$today'
     ORDER BY week_start DESC"
);
$raw_runs = $sr->fetchAll();

$runs = [];
foreach ($raw_runs as $run) {
    $rid = $run['run_id'];

    // All employees with shifts OR timbrature in this run's week
    $se = $db->prepare(
        "SELECT DISTINCT e.employee_id, e.name, e.contracted_hours, e.contracted_days
         FROM employees e
         WHERE e.employee_id IN (
             SELECT DISTINCT sa.employee_id FROM schedule_assignments sa
             WHERE sa.run_id = ? AND sa.shift_id IS NOT NULL
             UNION
             SELECT DISTINCT t2.employee_id FROM timbrature t2
             WHERE t2.work_date BETWEEN ? AND ?
         )
         ORDER BY e.name"
    );
    $se->execute([$rid, $run['week_start'], $run['week_end']]);

    $employees     = [];
    $run_proposed  = 0;
    $run_actual    = 0;
    $run_approved  = 0;
    $run_pending   = 0;
    $run_missing   = 0;
    $all_closed    = true;

    foreach ($se->fetchAll() as $emp) {
        $eid = $emp['employee_id'];

        $sd = $db->prepare(
            "SELECT sa.day_id, s.start_time as proposed_start, s.end_time as proposed_end,
                    (s.end_time - s.start_time) as proposed_hours
             FROM schedule_assignments sa
             JOIN shifts s ON s.shift_id = sa.shift_id
             WHERE sa.run_id = ? AND sa.employee_id = ? AND sa.shift_id IS NOT NULL"
        );
        $sd->execute([$rid, $eid]);

        $total_proposed = 0;
        $total_actual   = 0;
        $all_approved   = true;
        $emp_pending    = 0;
        $emp_missing    = 0;

        foreach ($sd->fetchAll() as $d) {
            $actual_date = date('Y-m-d', strtotime($run['week_start'] . ' +' . $d['day_id'] . ' days'));
            $tq = $db->prepare("SELECT * FROM timbrature WHERE employee_id=? AND work_date=?");
            $tq->execute([$eid, $actual_date]);
            $timb = $tq->fetch() ?: null;

            $ph = (float)$d['proposed_hours'];
            $total_proposed += $ph;

            $approved = $timb && in_array($timb['status'], ['approvato','corretto']);
            if (!$approved) $all_approved = false;
            if (!$timb) $emp_missing++;
            elseif ($timb['status'] === 'inviato') $emp_pending++;

            if ($approved) {
                $type = $timb['type'] ?? 'lavoro';
                if (in_array($type, ['ferie','malattia','bar_chiuso','riposo'])) {
                    $total_actual += $ph;
                } else {
                    $same = (bool)$timb['confirmed_as_proposed'] && $timb['status'] !== 'corretto';
                    $es   = $same ? $d['proposed_start'] : $timb['actual_start'];
                    $ee   = $same ? $d['proposed_end']   : $timb['actual_end'];
                    if ($es !== null && $ee !== null) $total_actual += (float)$ee - (float)$es;
                    if ($type === 'spezzato' && !$same && ($timb['actual_start2'] ?? null) !== null && ($timb['actual_end2'] ?? null) !== null) {
                        $total_actual += (float)$timb['actual_end2'] - (float)$timb['actual_start2'];
                    }
                }
            }
        }

        $contracted_adm      = (float)($emp['contracted_hours'] ?? 0);
        $contracted_days_adm = (int)($emp['contracted_days'] ?? 6);
        $avail_adm_q = $db->prepare("SELECT day_id FROM employee_available_days WHERE employee_id = ? ORDER BY day_id");
        $avail_adm_q->execute([$eid]);
        $avail_days_adm = array_map('intval', array_column($avail_adm_q->fetchAll(PDO::FETCH_ASSOC), 'day_id'));
        $eff_ref_adm    = $contracted_adm > 0 ? $contracted_adm : $total_proposed;
        $employees[] = [
            'employee_id'          => $eid,
            'name'                 => $emp['name'],
            'contracted_hours'     => $contracted_adm,
            'contracted_days'      => $contracted_days_adm,
            'available_days'       => $avail_days_adm,
            'total_proposed_hours' => round($total_proposed, 2),
            'total_actual_hours'   => $all_approved ? round($total_actual, 2) : null,
            'delta_hours'          => $all_approved ? round($total_actual - $eff_ref_adm, 2) : null,
            'all_approved'         => $all_approved,
            'pending_count'        => $emp_pending,
            'missing_count'        => $emp_missing,
        ];

        $run_proposed += $total_proposed;
        if ($all_approved) { $run_approved++; $run_actual += $total_actual; }
        else               { $all_closed = false; }
        $run_pending += $emp_pending;
        $run_missing += $emp_missing;
    }

    $runs[] = [
        'run_id'               => $rid,
        'week_start'           => $run['week_start'],
        'week_end'             => $run['week_end'],
        'employees'            => $employees,
        'all_closed'           => $all_closed,
        'employees_count'      => count($employees),
        'employees_approved'   => $run_approved,
        'run_pending'          => $run_pending,
        'run_missing'          => $run_missing,
        'total_proposed_hours' => round($run_proposed, 2),
        'total_actual_hours'   => $all_closed ? round($run_actual, 2) : null,
        'delta_hours'          => $all_closed ? round($run_actual - $run_proposed, 2) : null,
    ];
}

// ── Global statistics ─────────────────────────────────────────────────────────
$stat_proposed   = 0;
$stat_actual     = 0;
$weeks_closed    = 0;
$weeks_partial   = 0;
$weeks_plus      = 0;
$weeks_minus     = 0;
$weeks_balanced  = 0;

foreach ($runs as $r) {
    $stat_proposed += $r['total_proposed_hours'];
    if ($r['all_closed']) {
        $weeks_closed++;
        $stat_actual += $r['total_actual_hours'];
        if ($r['delta_hours'] > 0.01)      $weeks_plus++;
        elseif ($r['delta_hours'] < -0.01) $weeks_minus++;
        else                                $weeks_balanced++;
    } else {
        $weeks_partial++;
    }
}

$stats = [
    'total_weeks'      => count($runs),
    'weeks_closed'     => $weeks_closed,
    'weeks_partial'    => $weeks_partial,
    'weeks_plus'       => $weeks_plus,
    'weeks_minus'      => $weeks_minus,
    'weeks_balanced'   => $weeks_balanced,
    'total_proposed_h' => round($stat_proposed, 2),
    'total_actual_h'   => $weeks_closed > 0 ? round($stat_actual, 2) : null,
    'total_delta_h'    => $weeks_closed > 0 ? round($stat_actual - $stat_proposed, 2) : null,
];

json_ok(['runs' => $runs, 'stats' => $stats]);
