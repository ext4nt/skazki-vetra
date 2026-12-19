<?php

/**
 * Music with Google Lyria on OpenRouter (key from botik) into assets/music/{name}.mp3.
 *
 *   php tools/music.php [--model=google/lyria-4] name ...   (no names = all missing)
 */

define('BOTIK', getenv('BOTIK_PATH') ?: getenv('HOME').'/Herd/botik');
const ROOT = __DIR__.'/..';

require BOTIK.'/vendor/autoload.php';
$app = require BOTIK.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use Illuminate\Support\Facades\Http;

const COMMON = ' Instrumental only, no vocals, no singing. Soft anime visual novel soundtrack, seamless loop, gentle ending that can loop back.';

const TRACKS = [
    'title' => 'Main theme of a romantic slice-of-life anime visual novel about wind and a seaside town: airy piano melody, light strings, wind chimes, hopeful and a little nostalgic, 90 bpm.',
    'night' => 'Late night in a small apartment, a procrastinating writer alone at her desk: mellow lo-fi hip hop, soft electric piano, vinyl crackle, light rain, calm and slightly melancholic, 75 bpm.',
    'day' => 'Bright windy day in a seaside town, everyday life: cheerful acoustic guitar and ukulele, light percussion, glockenspiel, playful and bouncy, 110 bpm.',
    'cafe' => 'A cozy coffee shop in the morning: jazzy lo-fi, warm Rhodes piano, brushed drums, upright bass, relaxed and friendly, 85 bpm.',
    'library' => 'A quiet seaside library in the afternoon: delicate solo piano with soft music box, distant sea, tender and shy, slow, 65 bpm.',
    'rika' => 'Love theme for a loud but secretly anxious barista girl: lo-fi acoustic guitar ballad, intimate, warm, a little bittersweet, late night, 80 bpm.',
    'saya' => 'Love theme for a quiet shy librarian girl at sunset by the sea: soft piano and cello, gentle harp, tender and emotional, 70 bpm.',
    'festival' => 'The Wind Festival at night on the embankment: festive Japanese summer festival feel with shamisen and flute over a modern upbeat pop-orchestral backing, wind chimes, joyful climax, 120 bpm.',
];

$args = array_slice($argv, 1);
$model = 'google/lyria-4';
foreach ($args as $i => $arg) {
    if (str_starts_with($arg, '--model=')) {
        $model = substr($arg, 8);
        unset($args[$i]);
    }
}
$names = $args ?: array_keys(array_filter(TRACKS, fn ($k) => ! is_file(ROOT."/assets/music/{$k}.mp3"), ARRAY_FILTER_USE_KEY));
@mkdir(ROOT.'/assets/music', 0777, true);

foreach ($names as $name) {
    $started = microtime(true);
    $response = Http::timeout(300)->withToken(config('services.openrouter.api_key'))
        ->withOptions(['stream' => false])
        ->post('https://openrouter.ai/api/v1/chat/completions', [
            'model' => $model,
            'modalities' => ['audio', 'text'],
            'stream' => true,
            'messages' => [['role' => 'user', 'content' => TRACKS[$name].COMMON]],
        ]);
    $audio = '';
    $text = '';
    $error = null;
    foreach (explode("\n", $response->body()) as $line) {
        if (! str_starts_with($line, 'data: ') || trim($line) === 'data: [DONE]') {
            continue;
        }
        $chunk = json_decode(substr($line, 6), true);
        $error ??= $chunk['error']['message'] ?? null;
        $delta = $chunk['choices'][0]['delta'] ?? [];
        if (isset($delta['audio']['data'])) {
            $audio .= base64_decode($delta['audio']['data']);
        }
        $text .= $delta['content'] ?? '';
    }
    if ($audio === '') {
        echo "FAIL {$name}: ".($error ?? 'HTTP '.$response->status().' '.substr($response->body(), 0, 300))."\n";

        continue;
    }
    file_put_contents(ROOT."/assets/music/{$name}.mp3", $audio);
    printf("ok   %s  %d KB  %.0fs  %s\n", $name, strlen($audio) / 1024, microtime(true) - $started, trim(substr($text, 0, 120)));
}
