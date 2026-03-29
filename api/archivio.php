<?php
require_once 'config.php';
$p  = require_auth();
$db = get_db();

try { $db->exec("ALTER TABLE employees ADD COLUMN contracted_days TINYINT NOT NULL DEFAULT 6"); } catch(Exception $e2) {}
if ($p['role'] === 'admin') json_error(403, 'Solo i dipendenti possono accedere all\'archivio');
$my_emp_id = (int)$p['employee_id'];

if (method() !== 'GET') json_error(405, 'Metodo non supportato');

$today = date('Y-m-d');

// Ore/giorni contrattuali e giorni lavorativi del dipendente
$emp_ctr = $db->prepare("SELECT contracted_hours, contracted_days FROM employees WHERE employee_id = ?");
$emp_ctr->execute([$my_emp_id]);
$emp_ctr_row  = $emp_ctr->fetch();
$contracted_h    = (float)($emp_ctr_row['contracted_hours'] ?? 0);
$contracted_days = (int)($emp_ctr_row['contracted_days'] ?? 6);
$avail_arch_q = $db->prepare("SELECT day_id FROM employee_available_days WHERE employee_id = ? ORDER BY day_id");
$avail_arch_q->execute([$my_emp_id]);
$available_days = array_map('intval', array_column($avail_arch_q->fetchAll(PDO::FETCH_ASSOC), 'day_id'));
$num_avail      = count($available_days) > 0 ? count($available_days) : $contracted_days;

// Helper: lunedì della settimana
function arch_week_monday(string $date): string {
    $dow = (int)date('N', strtotime($date));
    return date('Y-m-d', strtotime('-' . ($dow - 1) . ' days', strtotime($date)));
}

// Legge activation_date da bar_config
$bc = $db->prepare("SELECT `value` FROM bar_config WHERE `key`='activation_date'");
$bc->execute();
$act_date = ($bc->fetch()['value'] ?? '2026-03-16');
$act_ws   = arch_week_monday($act_date);

// Settimana corrente (non ancora nel passato)
$cur_ws = arch_week_monday($today);

// Run confermati indicizzati per week_start
$runs_map = [];
foreach ($db->query("SELECT run_id, week_start FROM schedule_runs WHERE status='confermato'")->fetchAll() as $r) {
    $runs_map[$r['week_start']] = (int)$r['run_id'];
}

// Query turni riutilizzabile
$sa_q = $db->prepare(
    "SELECT sa.day_id, sh.start_time, sh.end_time,
            (sh.end_time - sh.start_time) as proposed_hours, d.day_name
     FROM schedule_assignments sa
     JOIN shifts sh ON sh.shift_id = sa.shift_id
     JOIN days_of_week d ON d.day_id = sa.day_id
     WHERE sa.run_id=? AND sa.employee_id=? AND sa.shift_id IS NOT NULL"
);

// Tutte le timbrature del dipendente dall'activation date
$all_t_q = $db->prepare(
    "SELECT * FROM timbrature WHERE employee_id=? AND work_date >= ? ORDER BY work_date"
);
$all_t_q->execute([$my_emp_id, $act_ws]);
$all_timbs = [];
foreach ($all_t_q->fetchAll() as $t) $all_timbs[$t['work_date']] = $t;

$day_names_arr = ['Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'];

// Genera settimane passate (dalla settimana precedente a quella corrente)
$runs = [];
$ptr  = $cur_ws; // dalla settimana corrente indietro; all_approved filtra quelle incomplete
while ($ptr >= $act_ws) {
    $we  = date('Y-m-d', strtotime($ptr . ' +5 days'));
    $rid = $runs_map[$ptr] ?? null;

    // Turni proposti (solo se esiste run confermato)
    $shifts = [];
    if ($rid) {
        $sa_q->execute([$rid, $my_emp_id]);
        foreach ($sa_q->fetchAll() as $s) $shifts[(int)$s['day_id']] = $s;
    }

    $days           = [];
    $total_proposed = 0;
    $total_actual   = 0;
    $all_approved   = true;
    $pending_days   = 0;

    for ($d = 0; $d <= 5; $d++) {
        $date  = date('Y-m-d', strtotime($ptr . " +$d days"));
        $shift = $shifts[$d] ?? null;
        $timb  = $all_timbs[$date] ?? null;
        $ph    = $shift ? (float)$shift['proposed_hours'] : 0;

        $total_proposed += $ph;
        $approved = $timb && in_array($timb['status'], ['approvato', 'corretto']);
        if (!$approved) {
            // I giorni non lavorativi senza timbratura non bloccano la chiusura della settimana
            $is_working_day = count($available_days) > 0 ? in_array($d, $available_days) : ($d < $contracted_days);
            if ($timb || $is_working_day) { $all_approved = false; $pending_days++; }
        }

        if ($approved) {
            $type = $timb['type'] ?? 'lavoro';
            if (in_array($type, ['ferie','malattia','bar_chiuso','riposo'])) {
                $is_avail_arch = count($available_days) > 0 ? in_array((int)$d, $available_days) : ($d < $contracted_days);
                $daily_ref     = ($is_avail_arch && $contracted_h > 0 && $num_avail > 0) ? $contracted_h / $num_avail : 0;
                $total_actual += $ph > 0 ? $ph : $daily_ref;
            } else {
                $same = (bool)$timb['confirmed_as_proposed'] && $timb['status'] !== 'corretto';
                $es   = $same ? ($shift['start_time'] ?? null) : $timb['actual_start'];
                $ee   = $same ? ($shift['end_time']   ?? null) : $timb['actual_end'];
                if ($es !== null && $ee !== null) $total_actual += (float)$ee - (float)$es;
                if ($type === 'spezzato' && !$same && ($timb['actual_start2'] ?? null) !== null && ($timb['actual_end2'] ?? null) !== null) {
                    $total_actual += (float)$timb['actual_end2'] - (float)$timb['actual_start2'];
                }
            }
        }

        $days[] = [
            'day_id'         => $d,
            'day_name'       => $shift ? $shift['day_name'] : $day_names_arr[$d],
            'date'           => $date,
            'proposed_start' => $shift ? $shift['start_time'] : null,
            'proposed_end'   => $shift ? $shift['end_time']   : null,
            'proposed_hours' => $ph,
            'timbratura'     => $timb,
        ];
    }

    $runs[] = [
        'run_id'               => $rid,
        'week_start'           => $ptr,
        'week_end'             => $we,
        'days'                 => $days,
        'total_proposed_hours' => round($total_proposed, 2),
        'total_actual_hours'   => $all_approved ? round($total_actual, 2) : null,
        'delta_hours'          => $all_approved ? round($total_actual - $contracted_h, 2) : null,
        'all_approved'         => $all_approved,
        'pending_days'         => $pending_days,
    ];

    $ptr = date('Y-m-d', strtotime($ptr . ' -7 days'));
}

// Solo settimane completamente chiuse finiscono nell'archivio
$runs = array_values(array_filter($runs, fn($r) => $r['all_approved']));

// ── Overall statistics ────────────────────────────────────────────────────────
$stat_proposed  = 0;
$stat_actual    = 0;
$weeks_plus     = 0;
$weeks_minus    = 0;
$weeks_balanced = 0;

foreach ($runs as $run) {
    $stat_proposed += $run['total_proposed_hours'];
    $stat_actual   += $run['total_actual_hours'];
    if ($run['delta_hours'] > 0.01)      $weeks_plus++;
    elseif ($run['delta_hours'] < -0.01) $weeks_minus++;
    else                                  $weeks_balanced++;
}

$n = count($runs);
$stats = [
    'total_weeks'      => $n,
    'weeks_approved'   => $n,
    'weeks_pending'    => 0,
    'weeks_plus'       => $weeks_plus,
    'weeks_minus'      => $weeks_minus,
    'weeks_balanced'   => $weeks_balanced,
    'total_proposed_h' => round($stat_proposed, 2),
    'total_actual_h'   => $n > 0 ? round($stat_actual, 2) : null,
    'total_delta_h'    => $n > 0 ? round($stat_actual - $contracted_h * $n, 2) : null,
];

json_ok(['runs' => $runs, 'stats' => $stats, 'contracted_hours' => $contracted_h, 'contracted_days' => $contracted_days, 'available_days' => $available_days]);
