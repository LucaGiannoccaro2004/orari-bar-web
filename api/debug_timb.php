<?php
require_once 'config.php';
$p = require_auth();
if (!is_admin($p)) json_error(403, 'Solo admin');
$db = get_db();

$rows = $db->query("SELECT id, employee_id, work_date, type, status, actual_start, actual_end, actual_start2, actual_end2, employee_actual_start, employee_actual_end, employee_actual_start2, employee_actual_end2, confirmed_as_proposed FROM timbrature WHERE type='spezzato' OR actual_start2 IS NOT NULL ORDER BY work_date DESC LIMIT 20")->fetchAll();
json_ok($rows);
