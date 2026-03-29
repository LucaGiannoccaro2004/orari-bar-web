<?php
require_once 'config.php';
$p  = require_auth();
$db = get_db();
$me = method();

$is_admin  = $p['role'] === 'admin';
$my_emp_id = $is_admin ? null : (int)$p['employee_id'];

// ── Auto-migration ─────────────────────────────────────────────────────────────
$db->exec("CREATE TABLE IF NOT EXISTS timbrature (
  id                    INT AUTO_INCREMENT PRIMARY KEY,
  run_id                INT NULL,
  employee_id           INT NOT NULL,
  work_date             DATE NOT NULL,
  day_id                TINYINT NOT NULL,
  proposed_start        DECIMAL(4,2) NULL,
  proposed_end          DECIMAL(4,2) NULL,
  actual_start          DECIMAL(4,2) NULL,
  actual_end            DECIMAL(4,2) NULL,
  confirmed_as_proposed TINYINT(1) NOT NULL DEFAULT 1,
  status                ENUM('inviato','approvato','corretto') NOT NULL DEFAULT 'inviato',
  note_employee         VARCHAR(300) NULL,
  note_admin            VARCHAR(300) NULL,
  submitted_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_at           DATETIME NULL,
  UNIQUE KEY uq_emp_date (employee_id, work_date)
)");
// Add type column if missing (idempotent migration)
try { $db->exec("ALTER TABLE timbrature ADD COLUMN type ENUM('lavoro','ferie','malattia') NOT NULL DEFAULT 'lavoro' AFTER confirmed_as_proposed"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature MODIFY COLUMN type ENUM('lavoro','ferie','malattia','bar_chiuso','riposo') NOT NULL DEFAULT 'lavoro'"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature ADD COLUMN employee_actual_start DECIMAL(4,2) NULL"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature ADD COLUMN employee_actual_end   DECIMAL(4,2) NULL"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE employees ADD COLUMN contracted_days TINYINT NOT NULL DEFAULT 6"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature ADD COLUMN actual_start2 DECIMAL(4,2) NULL"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature ADD COLUMN actual_end2 DECIMAL(4,2) NULL"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature ADD COLUMN employee_actual_start2 DECIMAL(4,2) NULL"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature ADD COLUMN employee_actual_end2 DECIMAL(4,2) NULL"); } catch(Exception $e) {}
try { $db->exec("ALTER TABLE timbrature MODIFY COLUMN type ENUM('lavoro','ferie','malattia','bar_chiuso','riposo','spezzato') NOT NULL DEFAULT 'lavoro'"); } catch(Exception $e) {}
// Fix records with type='' or type='lavoro' that have actual_start2 set — these are spezzato misclassified due to ENUM issue
try { $db->exec("UPDATE timbrature SET type='spezzato' WHERE actual_start2 IS NOT NULL AND type IN ('','lavoro')"); } catch(Exception $e) {}

// ── bar_config (chiave-valore per impostazioni generali) ───────────────────────
$db->exec("CREATE TABLE IF NOT EXISTS bar_config (
    `key`   VARCHAR(60)  NOT NULL PRIMARY KEY,
    `value` VARCHAR(255) NOT NULL
)");
try { $db->exec("INSERT IGNORE INTO bar_config (`key`,`value`) VALUES ('activation_date','2026-03-16')"); } catch(Exception $e) {}

// ── Helpers ────────────────────────────────────────────────────────────────────

// Fix type misclassified as '' or 'lavoro' when actual_start2 is set (ENUM migration issue)
function fix_timb(array $t): array {
    if (!empty($t['actual_start2']) && in_array($t['type'] ?? '', ['', 'lavoro'])) $t['type'] = 'spezzato';
    return $t;
}

function date_to_day_id(string $d): int {
    return ((int)date('N', strtotime($d))) - 1; // 0=Mon…5=Sat
}

// Restituisce il lunedì della settimana che contiene $date
function week_monday(string $date): string {
    $dow = (int)date('N', strtotime($date)); // 1=Lun…7=Dom
    return date('Y-m-d', strtotime('-' . ($dow - 1) . ' days', strtotime($date)));
}

// Legge il valore di una chiave da bar_config
function get_bar_config(PDO $db, string $key, string $default = ''): string {
    $s = $db->prepare("SELECT `value` FROM bar_config WHERE `key`=?");
    $s->execute([$key]);
    $row = $s->fetch();
    return $row ? $row['value'] : $default;
}

function get_run_for_date(PDO $db, string $date): ?array {
    $s = $db->prepare(
        "SELECT run_id, week_start, week_end FROM schedule_runs
         WHERE status = 'confermato' AND week_start <= ? AND week_end >= ?
         ORDER BY week_start DESC LIMIT 1"
    );
    $s->execute([$date, $date]);
    return $s->fetch() ?: null;
}

function get_proposed(PDO $db, int $run_id, int $emp_id, int $day_id): ?array {
    $s = $db->prepare(
        "SELECT s.start_time as proposed_start, s.end_time as proposed_end
         FROM schedule_assignments sa JOIN shifts s ON s.shift_id = sa.shift_id
         WHERE sa.run_id=? AND sa.employee_id=? AND sa.day_id=? AND sa.shift_id IS NOT NULL"
    );
    $s->execute([$run_id, $emp_id, $day_id]);
    return $s->fetch() ?: null;
}

// ── GET ────────────────────────────────────────────────────────────────────────
if ($me === 'GET') {
    $date = isset($_GET['date']) ? $_GET['date'] : date('Y-m-d');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) $date = date('Y-m-d');
    $day_id = date_to_day_id($date);

    // ── ADMIN ──────────────────────────────────────────────────────────────────
    if ($is_admin) {

        // ── Mode 0: run list summary (?runs=1) — genera settimane da activation_date ─
        if (isset($_GET['runs'])) {
            $today     = date('Y-m-d');
            $act_date  = get_bar_config($db, 'activation_date', '2026-03-16');
            $act_ws    = week_monday($act_date);
            $cur_ws    = week_monday($today);

            // Run confermati indicizzati per week_start
            $runs_map = [];
            foreach ($db->query("SELECT run_id, week_start FROM schedule_runs WHERE status='confermato'")->fetchAll() as $r) {
                $runs_map[$r['week_start']] = (int)$r['run_id'];
            }

            // Query conteggio dipendenti per settimana (riutilizzata)
            $eq = $db->prepare(
                "SELECT e.employee_id,
                        COUNT(DISTINCT CASE WHEN t.status IN ('approvato','corretto') THEN t.id END) AS approved_days,
                        COUNT(DISTINCT CASE WHEN t.status = 'inviato'                THEN t.id END) AS inviato_days
                 FROM employees e
                 LEFT JOIN timbrature t ON t.employee_id = e.employee_id AND t.work_date BETWEEN ? AND ?
                 WHERE e.employee_id IN (
                     SELECT DISTINCT sa.employee_id FROM schedule_assignments sa
                     WHERE sa.run_id = ? AND sa.shift_id IS NOT NULL
                     UNION
                     SELECT DISTINCT t2.employee_id FROM timbrature t2
                     WHERE t2.work_date BETWEEN ? AND ?
                 )
                 GROUP BY e.employee_id"
            );

            $result = [];
            $ptr = $cur_ws;
            while ($ptr >= $act_ws) {
                $we  = date('Y-m-d', strtotime($ptr . ' +5 days'));
                $rid = $runs_map[$ptr] ?? null;

                $emp_count = 0; $emp_confirmed = 0; $emp_waiting_admin = 0; $emp_waiting_emp = 0;
                $eq->execute([$ptr, $we, $rid ?? 0, $ptr, $we]);
                foreach ($eq->fetchAll() as $es) {
                    $emp_count++;
                    if ((int)$es['inviato_days'] > 0)       $emp_waiting_admin++;
                    elseif ((int)$es['approved_days'] >= 6) $emp_confirmed++;
                    else                                     $emp_waiting_emp++;
                }

                $result[] = [
                    'run_id'               => $rid,
                    'week_start'           => $ptr,
                    'week_end'             => $we,
                    'employees_count'      => $emp_count,
                    'emp_confirmed'        => $emp_confirmed,
                    'emp_waiting_admin'    => $emp_waiting_admin,
                    'emp_waiting_employee' => $emp_waiting_emp,
                ];
                $ptr = date('Y-m-d', strtotime($ptr . ' -7 days'));
            }
            json_ok(array_reverse($result)); // dal più vecchio al più recente
        }

        // ── Mode A: full-week view (?run_id=X) ─────────────────────────────────
        if (isset($_GET['run_id'])) {
            $rid = (int)$_GET['run_id'];
            $sr  = $db->prepare("SELECT run_id, week_start, week_end FROM schedule_runs WHERE run_id=? AND status='confermato'");
            $sr->execute([$rid]);
            $run = $sr->fetch();
            if (!$run) json_error(404, 'Run non trovato o non confermato');

            // All employees with shifts OR timbrature in this week
            $se = $db->prepare(
                "SELECT DISTINCT e.employee_id, e.name, e.contracted_hours, e.contracted_days
                 FROM employees e
                 WHERE e.employee_id IN (
                     SELECT DISTINCT sa.employee_id
                     FROM schedule_assignments sa
                     WHERE sa.run_id = ? AND sa.shift_id IS NOT NULL
                     UNION
                     SELECT DISTINCT t.employee_id
                     FROM timbrature t
                     WHERE t.work_date BETWEEN ? AND ?
                 )
                 ORDER BY e.name"
            );
            $se->execute([$rid, $run['week_start'], $run['week_end']]);
            $employees = [];
            foreach ($se->fetchAll() as $emp) {
                $eid = $emp['employee_id'];
                // Shifts for this employee in this run
                // Turni per questo dipendente in questo run (indicizzati per day_id)
                $sq = $db->prepare(
                    "SELECT sa.day_id, s.start_time, s.end_time,
                            (s.end_time - s.start_time) as proposed_hours, d.day_name
                     FROM schedule_assignments sa
                     JOIN shifts s ON s.shift_id = sa.shift_id
                     JOIN days_of_week d ON d.day_id = sa.day_id
                     WHERE sa.run_id=? AND sa.employee_id=? AND sa.shift_id IS NOT NULL"
                );
                $sq->execute([$rid, $eid]);
                $shifts = [];
                foreach ($sq->fetchAll() as $s) $shifts[(int)$s['day_id']] = $s;

                // Timbrature dell'intera settimana (indicizzate per data)
                $tq = $db->prepare("SELECT * FROM timbrature WHERE employee_id=? AND work_date BETWEEN ? AND ?");
                $tq->execute([$eid, $run['week_start'], $run['week_end']]);
                $timbs = [];
                foreach ($tq->fetchAll() as $t) $timbs[$t['work_date']] = fix_timb($t);

                $day_names_map = ['Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'];
                $days = [];
                $total_proposed = 0;
                $total_actual   = 0;
                $pending        = 0;
                $all_approved   = true;

                for ($d = 0; $d <= 5; $d++) {
                    $actual_date = date('Y-m-d', strtotime($run['week_start'] . " +$d days"));
                    $shift = $shifts[$d] ?? null;
                    $timb  = $timbs[$actual_date] ?? null;
                    $ph    = $shift ? (float)$shift['proposed_hours'] : 0;

                    $total_proposed += $ph;

                    $approved = $timb && in_array($timb['status'], ['approvato', 'corretto']);
                    if (!$approved) $all_approved = false;
                    if ($timb && $timb['status'] === 'inviato') $pending++;

                    if ($approved && $timb) {
                        $type = $timb['type'] ?? 'lavoro';
                        if (in_array($type, ['ferie','malattia','bar_chiuso','riposo'])) {
                            $total_actual += $ph;
                        } else {
                            $same = (bool)$timb['confirmed_as_proposed'] && $timb['status'] !== 'corretto';
                            $es = $same ? ($shift['start_time'] ?? null) : $timb['actual_start'];
                            $ee = $same ? ($shift['end_time']   ?? null) : $timb['actual_end'];
                            if ($es !== null && $ee !== null) $total_actual += (float)$ee - (float)$es;
                            if (($timb['type'] ?? 'lavoro') === 'spezzato' && !$same && ($timb['actual_start2'] ?? null) !== null && ($timb['actual_end2'] ?? null) !== null) {
                                $total_actual += (float)$timb['actual_end2'] - (float)$timb['actual_start2'];
                            }
                        }
                    }

                    $days[] = [
                        'day_id'         => $d,
                        'day_name'       => $shift ? $shift['day_name'] : $day_names_map[$d],
                        'date'           => $actual_date,
                        'proposed_start' => $shift ? $shift['start_time'] : null,
                        'proposed_end'   => $shift ? $shift['end_time']   : null,
                        'proposed_hours' => $ph,
                        'timbratura'     => $timb,
                    ];
                }

                $contracted_emp      = (float)($emp['contracted_hours'] ?? 0);
                $contracted_days_emp = (int)($emp['contracted_days'] ?? 6);
                $avail_q2 = $db->prepare("SELECT day_id FROM employee_available_days WHERE employee_id = ? ORDER BY day_id");
                $avail_q2->execute([$eid]);
                $avail_days_emp = array_map('intval', array_column($avail_q2->fetchAll(PDO::FETCH_ASSOC), 'day_id'));
                $num_avail_emp  = count($avail_days_emp) > 0 ? count($avail_days_emp) : $contracted_days_emp;
                $eff_ref        = $contracted_emp > 0 ? $contracted_emp : $total_proposed;
                $employees[] = [
                    'employee_id'          => $eid,
                    'name'                 => $emp['name'],
                    'contracted_hours'     => $contracted_emp,
                    'contracted_days'      => $contracted_days_emp,
                    'available_days'       => $avail_days_emp,
                    'days'                 => $days,
                    'total_proposed_hours' => round($total_proposed, 2),
                    'total_actual_hours'   => $all_approved ? round($total_actual, 2) : null,
                    'delta_hours'          => $all_approved ? round($total_actual - $eff_ref, 2) : null,
                    'all_approved'         => $all_approved,
                    'pending_count'        => $pending,
                ];
            }

            // Run-level totals
            $run_pending  = array_sum(array_column($employees, 'pending_count'));
            $run_approved = count(array_filter($employees, fn($e) => $e['all_approved']));
            json_ok([
                'run'            => $run,
                'employees'      => $employees,
                'total_pending'  => $run_pending,
                'total_approved' => $run_approved,
            ]);
        }

        // ── Mode A-bis: week detail senza run (?week_start=YYYY-MM-DD) ────────────
        if (isset($_GET['week_start']) && !isset($_GET['run_id'])) {
            $ws = $_GET['week_start'];
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $ws)) json_error(400, 'week_start non valido');
            $we = date('Y-m-d', strtotime($ws . ' +5 days'));
            $virtual_run = ['run_id' => null, 'week_start' => $ws, 'week_end' => $we];

            // Dipendenti che hanno timbrature questa settimana (no shifts disponibili)
            $se = $db->prepare(
                "SELECT DISTINCT e.employee_id, e.name, e.contracted_hours, e.contracted_days
                 FROM employees e
                 JOIN timbrature t ON t.employee_id = e.employee_id
                 WHERE t.work_date BETWEEN ? AND ?
                 ORDER BY e.name"
            );
            $se->execute([$ws, $we]);
            $day_names_map = ['Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'];
            $employees = [];
            foreach ($se->fetchAll() as $emp) {
                $eid = $emp['employee_id'];
                $tq  = $db->prepare("SELECT * FROM timbrature WHERE employee_id=? AND work_date BETWEEN ? AND ?");
                $tq->execute([$eid, $ws, $we]);
                $timbs = [];
                foreach ($tq->fetchAll() as $t) $timbs[$t['work_date']] = fix_timb($t);

                $days = []; $total_actual = 0; $all_approved = true; $pending = 0;
                for ($d = 0; $d <= 5; $d++) {
                    $actual_date = date('Y-m-d', strtotime($ws . " +$d days"));
                    $timb = $timbs[$actual_date] ?? null;
                    $approved = $timb && in_array($timb['status'], ['approvato','corretto']);
                    if (!$approved) $all_approved = false;
                    if ($timb && $timb['status'] === 'inviato') $pending++;
                    if ($approved && $timb && in_array($timb['type'] ?? 'lavoro', ['lavoro','spezzato'])) {
                        $same_abis = (bool)$timb['confirmed_as_proposed'] && $timb['status'] !== 'corretto';
                        if ($timb['actual_start'] !== null && $timb['actual_end'] !== null)
                            $total_actual += (float)$timb['actual_end'] - (float)$timb['actual_start'];
                        if (($timb['type'] ?? 'lavoro') === 'spezzato' && !$same_abis && ($timb['actual_start2'] ?? null) !== null && ($timb['actual_end2'] ?? null) !== null) {
                            $total_actual += (float)$timb['actual_end2'] - (float)$timb['actual_start2'];
                        }
                    }
                    $days[] = ['day_id' => $d, 'day_name' => $day_names_map[$d], 'date' => $actual_date,
                               'proposed_start' => null, 'proposed_end' => null, 'proposed_hours' => 0, 'timbratura' => $timb];
                }
                $contracted_emp_v      = (float)($emp['contracted_hours'] ?? 0);
                $contracted_days_emp_v = (int)($emp['contracted_days'] ?? 6);
                $avail_q3 = $db->prepare("SELECT day_id FROM employee_available_days WHERE employee_id = ? ORDER BY day_id");
                $avail_q3->execute([$eid]);
                $avail_days_emp_v = array_map('intval', array_column($avail_q3->fetchAll(PDO::FETCH_ASSOC), 'day_id'));
                $employees[] = ['employee_id' => $eid, 'name' => $emp['name'],
                                'contracted_hours'     => $contracted_emp_v,
                                'contracted_days'      => $contracted_days_emp_v,
                                'available_days'       => $avail_days_emp_v,
                                'days'                 => $days,
                                'total_proposed_hours' => 0,
                                'total_actual_hours'   => $all_approved ? round($total_actual, 2) : null,
                                'delta_hours'          => $all_approved ? round($total_actual - $contracted_emp_v, 2) : null,
                                'all_approved'         => $all_approved, 'pending_count' => $pending];
            }
            $run_pending  = array_sum(array_column($employees, 'pending_count'));
            $run_approved = count(array_filter($employees, fn($e) => $e['all_approved']));
            json_ok(['run' => $virtual_run, 'employees' => $employees,
                     'total_pending' => $run_pending, 'total_approved' => $run_approved]);
        }

        // ── Mode B: single-date view (?date=YYYY-MM-DD) — kept for compatibility ─
        $run = get_run_for_date($db, $date);
        $employees = [];
        if ($run) {
            $s = $db->prepare(
                "SELECT e.employee_id, e.name,
                        s.start_time as proposed_start, s.end_time as proposed_end,
                        (s.end_time - s.start_time) as proposed_hours
                 FROM schedule_assignments sa
                 JOIN employees e ON e.employee_id = sa.employee_id
                 JOIN shifts s ON s.shift_id = sa.shift_id
                 WHERE sa.run_id=? AND sa.day_id=? AND sa.shift_id IS NOT NULL
                 ORDER BY e.name"
            );
            $s->execute([$run['run_id'], $day_id]);
            foreach ($s->fetchAll() as $emp) {
                $t = $db->prepare("SELECT * FROM timbrature WHERE employee_id=? AND work_date=?");
                $t->execute([$emp['employee_id'], $date]);
                $raw = $t->fetch(); $emp['timbratura'] = $raw ? fix_timb($raw) : null;
                $employees[] = $emp;
            }
        }
        json_ok(['date' => $date, 'run' => $run, 'employees' => $employees]);
    }

    // ── EMPLOYEE: settimane da activation_date, indipendenti dai run ─────────────
    $today_emp     = date('Y-m-d');
    $day_names_arr = ['Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'];

    $act_date = get_bar_config($db, 'activation_date', '2026-03-16');
    $act_ws   = week_monday($act_date);
    $cur_ws   = week_monday($today_emp);

    // Ore/giorni contrattuali e giorni lavorativi del dipendente (necessari nel loop)
    $emp_contr_q = $db->prepare("SELECT contracted_hours, contracted_days FROM employees WHERE employee_id = ?");
    $emp_contr_q->execute([$my_emp_id]);
    $emp_contr_row = $emp_contr_q->fetch();
    $contracted_h    = (float)($emp_contr_row['contracted_hours'] ?? 0);
    $contracted_days = (int)($emp_contr_row['contracted_days'] ?? 6);
    $avail_q = $db->prepare("SELECT day_id FROM employee_available_days WHERE employee_id = ? ORDER BY day_id");
    $avail_q->execute([$my_emp_id]);
    $available_days = array_map('intval', array_column($avail_q->fetchAll(PDO::FETCH_ASSOC), 'day_id'));
    $num_avail      = count($available_days) > 0 ? count($available_days) : $contracted_days;

    // Run confermati indicizzati per week_start (per ottenere i turni proposti)
    $runs_map = [];
    foreach ($db->query("SELECT run_id, week_start, week_end FROM schedule_runs WHERE status='confermato'")->fetchAll() as $r) {
        $runs_map[$r['week_start']] = (int)$r['run_id'];
    }

    // Query turni riutilizzabile
    $sa_q = $db->prepare(
        "SELECT sa.day_id, sh.start_time, sh.end_time, d.day_name,
                (sh.end_time - sh.start_time) as proposed_hours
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
    foreach ($all_t_q->fetchAll() as $t) $all_timbs[$t['work_date']] = fix_timb($t);

    // Genera una entry per ogni settimana (dal più recente al più vecchio)
    $runs = [];
    $ptr  = $cur_ws;
    while ($ptr >= $act_ws) {
        $we  = date('Y-m-d', strtotime($ptr . ' +5 days'));
        $rid = $runs_map[$ptr] ?? null;

        // Turni proposti (solo se esiste un run confermato per questa settimana)
        $shifts = [];
        if ($rid) {
            $sa_q->execute([$rid, $my_emp_id]);
            foreach ($sa_q->fetchAll() as $s) $shifts[(int)$s['day_id']] = $s;
        }

        $days = [];
        $total_proposed = 0; $total_actual = 0; $all_approved = true;

        for ($d = 0; $d <= 5; $d++) {
            $date  = date('Y-m-d', strtotime($ptr . " +$d days"));
            $shift = $shifts[$d] ?? null;
            $timb  = $all_timbs[$date] ?? null;
            $ph    = $shift ? (float)$shift['proposed_hours'] : null;

            $total_proposed += $ph ?? 0;
            $approved = $timb && in_array($timb['status'], ['approvato', 'corretto']);
            if (!$approved) $all_approved = false;
            if ($approved) {
                $type = $timb['type'] ?? 'lavoro';
                if (in_array($type, ['ferie','malattia','bar_chiuso','riposo'])) {
                    $is_avail  = count($available_days) > 0 ? in_array($d, $available_days) : ($d < $contracted_days);
                    $daily_ref = ($is_avail && $contracted_h > 0 && $num_avail > 0) ? $contracted_h / $num_avail : 0;
                    $total_actual += $ph ?? $daily_ref;
                } else {
                    $same = (bool)$timb['confirmed_as_proposed'] && $timb['status'] !== 'corretto';
                    $es   = $same ? ($shift['start_time'] ?? null) : $timb['actual_start'];
                    $ee   = $same ? ($shift['end_time']   ?? null) : $timb['actual_end'];
                    if ($es !== null && $ee !== null) $total_actual += (float)$ee - (float)$es;
                    if (($timb['type'] ?? 'lavoro') === 'spezzato' && !$same && ($timb['actual_start2'] ?? null) !== null && ($timb['actual_end2'] ?? null) !== null) {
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
            'all_approved'         => $all_approved,
        ];

        $ptr = date('Y-m-d', strtotime($ptr . ' -7 days'));
    }

    json_ok(['runs' => $runs, 'contracted_hours' => $contracted_h, 'contracted_days' => $contracted_days, 'available_days' => $available_days]);
}

// ── POST (employee batch-submits one or more days) ────────────────────────────
if ($me === 'POST') {
    if ($is_admin) json_error(403, 'Solo i dipendenti possono inviare timbrature');

    $b    = body();
    $rows = $b['rows'] ?? [];
    if (!$rows) json_error(400, 'rows richiesti');

    $today    = date('Y-m-d');
    $inserted = 0;

    foreach ($rows as $row) {
        $date = $row['date'] ?? null;
        if (!$date || $date > $today) continue; // skip future or missing

        $did = date_to_day_id($date);

        // Look up confirmed run for this date (optional — purely for proposed overlay)
        $run_for_day = get_run_for_date($db, $date);
        $r_id        = $run_for_day ? $run_for_day['run_id'] : null;
        $proposed    = ($r_id !== null) ? get_proposed($db, $r_id, $my_emp_id, $did) : null;
        // proposed may be null if no shift — that's fine (free-form entry)

        // Skip already admin-approved
        $s2 = $db->prepare("SELECT id, status FROM timbrature WHERE employee_id=? AND work_date=?");
        $s2->execute([$my_emp_id, $date]);
        $existing = $s2->fetch();
        if ($existing && in_array($existing['status'], ['approvato', 'corretto'])) continue;

        $type = isset($row['type']) && in_array($row['type'], ['lavoro','ferie','malattia','bar_chiuso','riposo','spezzato']) ? $row['type'] : 'lavoro';
        $same = (!empty($row['confirmed_as_proposed']) && $type === 'lavoro' && $proposed) ? 1 : 0;
        if ($type !== 'lavoro' && $type !== 'spezzato') {
            $a_s = null; $a_e = null; $same = 0;
        } else {
            $a_s = $same ? null : (isset($row['actual_start']) && $row['actual_start'] !== '' ? (float)$row['actual_start'] : null);
            $a_e = $same ? null : (isset($row['actual_end'])   && $row['actual_end']   !== '' ? (float)$row['actual_end']   : null);
        }
        $a_s2 = ($type === 'spezzato' && isset($row['actual_start2']) && $row['actual_start2'] !== '') ? (float)$row['actual_start2'] : null;
        $a_e2 = ($type === 'spezzato' && isset($row['actual_end2'])   && $row['actual_end2']   !== '') ? (float)$row['actual_end2']   : null;
        $ps   = $proposed['proposed_start'] ?? null;
        $pe   = $proposed['proposed_end']   ?? null;
        $note = $row['note_employee'] ?? null;
        $now  = date('Y-m-d H:i:s');

        if ($existing) {
            $db->prepare(
                "UPDATE timbrature SET run_id=?, day_id=?, proposed_start=?, proposed_end=?,
                 actual_start=?, actual_end=?, employee_actual_start=?, employee_actual_end=?,
                 actual_start2=?, actual_end2=?, employee_actual_start2=?, employee_actual_end2=?,
                 confirmed_as_proposed=?, type=?,
                 note_employee=?, status='inviato', submitted_at=?, approved_at=NULL, note_admin=NULL
                 WHERE id=?"
            )->execute([$r_id, $did, $ps, $pe, $a_s, $a_e, $a_s, $a_e,
                        $a_s2, $a_e2, $a_s2, $a_e2, $same, $type, $note, $now, $existing['id']]);
        } else {
            $db->prepare(
                "INSERT INTO timbrature
                 (run_id, employee_id, work_date, day_id, proposed_start, proposed_end,
                  actual_start, actual_end, employee_actual_start, employee_actual_end,
                  actual_start2, actual_end2, employee_actual_start2, employee_actual_end2,
                  confirmed_as_proposed, type, note_employee, status, submitted_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'inviato',?)"
            )->execute([$r_id, $my_emp_id, $date, $did, $ps, $pe,
                        $a_s, $a_e, $a_s, $a_e, $a_s2, $a_e2, $a_s2, $a_e2,
                        $same, $type, $note, $now]);
        }
        $inserted++;
    }

    json_ok(['inserted' => $inserted]);
}

// ── PATCH (admin approves / corrects a single timbratura) ─────────────────────
if ($me === 'PATCH') {
    if (!$is_admin) json_error(403, 'Solo admin può approvare');
    $id = isset($_GET['id']) ? (int)$_GET['id'] : null;
    if (!$id) json_error(400, 'id richiesto');

    $b          = body();
    $new_status = $b['status']      ?? 'approvato';
    $note_admin = $b['note_admin']  ?? null;
    $new_type   = isset($b['type']) && in_array($b['type'], ['lavoro','ferie','malattia','bar_chiuso','riposo','spezzato']) ? $b['type'] : null;
    $adm_s      = isset($b['admin_start']) && $b['admin_start'] !== '' ? (float)$b['admin_start'] : null;
    $adm_e      = isset($b['admin_end'])   && $b['admin_end']   !== '' ? (float)$b['admin_end']   : null;
    $adm_s2     = isset($b['admin_start2']) && $b['admin_start2'] !== '' ? (float)$b['admin_start2'] : null;
    $adm_e2     = isset($b['admin_end2'])   && $b['admin_end2']   !== '' ? (float)$b['admin_end2']   : null;

    // Non-lavoro/spezzato types have no time range
    if ($new_type && !in_array($new_type, ['lavoro','spezzato'])) { $adm_s = null; $adm_e = null; }
    // Non-spezzato types have no second time range
    if ($new_type && $new_type !== 'spezzato') { $adm_s2 = null; $adm_e2 = null; }

    if (!in_array($new_status, ['approvato', 'corretto'])) json_error(400, 'Status non valido');

    $s = $db->prepare("SELECT id, status, work_date, employee_id, actual_start, actual_end, employee_actual_start, employee_actual_end FROM timbrature WHERE id=?");
    $s->execute([$id]);
    $existing = $s->fetch();
    if (!$existing) json_error(404, 'Timbratura non trovata');

    $was_approved = in_array($existing['status'], ['approvato', 'corretto']);
    $now = date('Y-m-d H:i:s');
    if ($new_status === 'corretto') {
        // Se employee_actual_start non è ancora salvato, preserva l'orario originale del dipendente
        $emp_s = $existing['employee_actual_start'] ?? $existing['actual_start'];
        $emp_e = $existing['employee_actual_end']   ?? $existing['actual_end'];
        $type_col = $new_type ?? 'lavoro';
        $db->prepare(
            "UPDATE timbrature SET status=?, note_admin=?, approved_at=?, actual_start=?, actual_end=?,
             actual_start2=?, actual_end2=?,
             employee_actual_start=COALESCE(employee_actual_start, ?),
             employee_actual_end=COALESCE(employee_actual_end, ?), type=? WHERE id=?"
        )->execute([$new_status, $note_admin, $now, $adm_s, $adm_e, $adm_s2, $adm_e2, $emp_s, $emp_e, $type_col, $id]);
    } else {
        $db->prepare(
            "UPDATE timbrature SET status=?, note_admin=?, approved_at=? WHERE id=?"
        )->execute([$new_status, $note_admin, $now, $id]);
    }

    // Email al dipendente quando si corregge una timbratura già approvata/corretta
    if ($new_status === 'corretto' && $was_approved) {
        try {
            try { $db->exec("ALTER TABLE employees ADD COLUMN email VARCHAR(120) NULL"); } catch(Exception $e2) {}
            $eq = $db->prepare("SELECT name, email FROM employees WHERE employee_id = ?");
            $eq->execute([$existing['employee_id']]);
            $emp_data = $eq->fetch();
            if ($emp_data && !empty($emp_data['email'])) {
                $fmt_t   = fn(?float $v): string => $v === null ? '—'
                    : sprintf('%02d:%02d', (int)$v, (int)round(($v - (int)$v) * 60));
                $date_it = date('d/m/Y', strtotime($existing['work_date']));
                $subj    = '=?UTF-8?B?' . base64_encode("Correzione orario — $date_it") . '?=';
                $body    = "Ciao {$emp_data['name']},\r\n\r\n"
                         . "Il tuo orario del $date_it è stato corretto dall'amministratore.\r\n\r\n"
                         . "Nuovo orario: {$fmt_t($adm_s)} – {$fmt_t($adm_e)}\r\n";
                if ($note_admin) $body .= "\r\nNota: $note_admin\r\n";
                $body   .= "\r\nOrari Bar";
                $headers = "From: noreply@lucagiannoccaro.it\r\nContent-Type: text/plain; charset=UTF-8";
                @mail($emp_data['email'], $subj, $body, $headers);
            }
        } catch(Exception $e_mail) { /* ignora errori email */ }
    }

    json_ok(['status' => $new_status]);
}

json_error(405, 'Metodo non supportato');
