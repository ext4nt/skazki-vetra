# Сказки ветра

Маленькая визуальная новелла-шутка (8–10 минут, 3 концовки). Посвящается Krolebelka.

Статичный сайт: `index.html`, `engine.js` (движок), `story.js` (весь сценарий — формат описан в его шапке), `assets/`.

Локально: `python3 -m http.server 8777` в этой папке → http://localhost:8777.
Выложить: залить папку целиком (без `art/` и `tools/`) на Cloudflare Pages / GitHub Pages / Netlify.

## Как делались ассеты
- `BIBLE.md` — персонажи, места, стиль.
- Референсы героинь, фоны, заставка и CG — Codex по подписке (`tools/codex-*.md`).
- Эмоции спрайтов — Nano Banana 2 через Runware по референсу (`tools/runware.php jobs.json`), фон убран BiRefNet.
- Озвучка — ElevenLabs v4 на OpenRouter (`tools/voice.php`), музыка — Google Lyria 4 на OpenRouter (`tools/music.php`).
- Ключи берутся из проекта бота (`~/Herd/botik`), стоимость генераций — `art/costs.csv`.
