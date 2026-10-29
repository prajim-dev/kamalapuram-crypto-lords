<?php
// Same-site relay for Supabase Auth and REST calls.
// Some Indian ISPs block *.supabase.co, so the game talks to this file on its own domain and it forwards
// the call to the Supabase project named in config.php. Only auth/v1 and rest/v1 paths are forwarded.
// Nothing is stored or logged here.

require __DIR__ . '/config.php'; // defines SUPABASE_UPSTREAM, e.g. https://abc.supabase.co

$path = isset($_GET['p']) ? $_GET['p'] : '';
if (!preg_match('#^(auth|rest)/v1/[A-Za-z0-9_./-]*$#', $path) || strpos($path, '..') !== false) {
  http_response_code(404);
  header('Content-Type: application/json');
  echo '{"error":"not found"}';
  exit;
}

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'OPTIONS') { http_response_code(204); exit; } // same origin, so no CORS needed

$query = $_GET;
unset($query['p']);
$url = SUPABASE_UPSTREAM . '/' . $path . ($query ? '?' . http_build_query($query) : '');

$pass = ['apikey', 'authorization', 'content-type', 'prefer', 'accept', 'accept-profile', 'content-profile', 'range', 'x-client-info', 'x-supabase-api-version'];
$headers = [];
$seen = [];
foreach (function_exists('getallheaders') ? getallheaders() : [] as $name => $value) {
  if (in_array(strtolower($name), $pass, true)) { $headers[] = $name . ': ' . $value; $seen[strtolower($name)] = true; }
}
// Some hosts hide these from getallheaders(); fall back to the server variables.
foreach (['apikey' => 'HTTP_APIKEY', 'authorization' => 'HTTP_AUTHORIZATION', 'content-type' => 'CONTENT_TYPE', 'prefer' => 'HTTP_PREFER', 'x-client-info' => 'HTTP_X_CLIENT_INFO'] as $name => $var) {
  $v = isset($_SERVER[$var]) ? $_SERVER[$var] : (isset($_SERVER['REDIRECT_' . $var]) ? $_SERVER['REDIRECT_' . $var] : null);
  if (!isset($seen[$name]) && $v !== null && $v !== '') $headers[] = $name . ': ' . $v;
}
if (!empty($_SERVER['REMOTE_ADDR'])) $headers[] = 'X-Forwarded-For: ' . $_SERVER['REMOTE_ADDR'];

$out = [];
$ch = curl_init($url);
curl_setopt_array($ch, [
  CURLOPT_CUSTOMREQUEST => $method,
  CURLOPT_HTTPHEADER => $headers,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_FOLLOWLOCATION => false, // email links answer with a redirect back to the game; pass it on
  CURLOPT_CONNECTTIMEOUT => 10,
  CURLOPT_TIMEOUT => 30,
  CURLOPT_HEADERFUNCTION => function ($c, $line) use (&$out) {
    $p = strpos($line, ':');
    if ($p !== false) {
      $name = strtolower(trim(substr($line, 0, $p)));
      if (in_array($name, ['content-type', 'content-range', 'location', 'preference-applied', 'x-supabase-api-version'], true)) $out[] = trim($line);
    }
    return strlen($line);
  },
]);
if (!in_array($method, ['GET', 'HEAD'], true)) curl_setopt($ch, CURLOPT_POSTFIELDS, file_get_contents('php://input'));

$body = curl_exec($ch);
if ($body === false) {
  http_response_code(502);
  header('Content-Type: application/json');
  echo '{"error":"upstream unreachable"}';
  exit;
}
http_response_code(curl_getinfo($ch, CURLINFO_RESPONSE_CODE));
curl_close($ch);
header('Cache-Control: no-store');
foreach ($out as $h) header($h);
echo $body;
