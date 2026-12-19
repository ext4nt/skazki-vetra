<?php

/**
 * Voices every line of story.js marked «^id» with botik's OpenRouterSpeech
 * (ElevenLabs on OpenRouter) into assets/voice/{id}.mp3.
 *
 *   php tools/voice.php [--force] [id ...]
 */

define('BOTIK', getenv('BOTIK_PATH') ?: getenv('HOME').'/Herd/botik');
const ROOT = __DIR__.'/..';

require BOTIK.'/vendor/autoload.php';
$app = require BOTIK.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Process;

const MODEL = 'elevenlabs/eleven-v4-turbo';
const VOICES = ['rika' => 'sarah', 'saya' => 'bella', 'miki' => 'laura'];

/** Audio tags the model acts out, per line. */
const TAGS = [
    'rika_01' => '[cheerful] ',
    'rika_02' => '[laughs] ',
    'rika_03' => '[nervous] ',
    'rika_04' => '[softly] ',
    'rika_05' => '[embarrassed] ',
    'rika_06' => '[softly] ',
    'rika_07' => '[excited] ',
    'saya_01' => '[whispers] ',
    'saya_02' => '[shyly] ',
    'saya_03' => '[softly] ',
    'saya_04' => '[softly] ',
    'saya_05' => '[whispers] ',
    'saya_06' => '[whispers] ',
    'saya_07' => '[softly] ',
    'miki_01' => '[shouts] ',
    'miki_02' => '[excited] ',
    'miki_03' => '[shouts] ',
];

$args = array_slice($argv, 1);
$force = in_array('--force', $args, true);
$only = array_values(array_diff($args, ['--force']));

preg_match_all('/^(rika|saya|miki):\s*(.*?)\s+\^(\w+)$/mu', file_get_contents(ROOT.'/story.js'), $lines, PREG_SET_ORDER);
@mkdir(ROOT.'/assets/voice', 0777, true);

foreach ($lines as [, $who, $text, $id]) {
    $out = ROOT."/assets/voice/{$id}.m4a";
    if (($only && ! in_array($id, $only, true)) || (! $force && ! $only && is_file($out))) {
        continue;
    }
    $input = (TAGS[$id] ?? '').str_replace(['«', '»'], '"', $text);
    try {
        speak($input, VOICES[$who], $out);
        echo "ok   {$id}  {$input}\n";
    } catch (Throwable $e) {
        echo "FAIL {$id}: {$e->getMessage()}\n";
    }
}

/** PCM from OpenRouter → WAV → AAC (.m4a) with macOS afconvert (Homebrew ffmpeg is broken). */
function speak(string $text, string $voice, string $out): void
{
    $response = Http::timeout(120)->withToken(config('services.openrouter.api_key'))
        ->post('https://openrouter.ai/api/v1/audio/speech', ['model' => MODEL, 'input' => $text, 'voice' => $voice, 'response_format' => 'pcm']);
    if ($response->failed() || $response->body() === '') {
        throw new RuntimeException($response->json('error.message') ?? 'HTTP '.$response->status());
    }
    preg_match('/rate=(\d+)/', (string) $response->header('Content-Type'), $m);
    $rate = (int) ($m[1] ?? 24000);
    $pcm = $response->body();
    $wav = tempnam(sys_get_temp_dir(), 'v').'.wav';
    file_put_contents($wav, 'RIFF'.pack('V', 36 + strlen($pcm)).'WAVEfmt '.pack('VvvVVvv', 16, 1, 1, $rate, $rate * 2, 2, 16).'data'.pack('V', strlen($pcm)).$pcm);
    $result = Process::run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '64000', $wav, $out]);
    @unlink($wav);
    if ($result->failed()) {
        throw new RuntimeException($result->errorOutput());
    }
}
