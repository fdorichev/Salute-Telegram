# AGENTS.md — памятка для ИИ-агентов

Проект: **Салютница** — интерактивный зимний салют над ночным городом (Telegram Mini App и обычный браузер).
Стек: three.js 0.160 (ядро + аддоны пост-обработки), esbuild 0.28, чистый JS (ES-модули) и CSS. Без фреймворков.

## Главные правила

1. **Правь исходники, а не бандл.** Код живёт в `src/`, `index.html`, `style.css`, `build.mjs`. `app.js` — собранный минифицированный бандл, руками его не трогают.
2. После любых изменений в `src/`:
   ```bash
   npm install        # один раз, если нет node_modules
   npm run build      # esbuild -> app.js
   node --check app.js
   ```
3. Коммить и `src/`, и пересобранный `app.js` (локальный запуск открывает его напрямую). GitHub Pages собирает workflow `.github/workflows/deploy.yml`: на каждый push в `main` он запускает `npm ci && npm run build && node --check app.js` и публикует `index.html`, `style.css`, `app.js`.
4. **Никаких внешних ассетов**: ни текстур, ни моделей, ни аудиофайлов. Всё окружение, частицы, окна, лёд и звук процедурные (canvas/DataTexture/шейдеры/Web Audio).
5. Язык интерфейса и документации — русский; комментарии в коде — по-английски, короткие, в стиле окружающего кода.
6. Не ломай производительность: частицы остаются одной `InstancedBufferGeometry` (1 draw call), физика — в вершинном шейдере, в кадре нет аллокаций объектов. Новые зависимости — только при явной необходимости.
7. Проверяй запуском: подними локальный сервер и посмотри страницу в браузере (см. «Локальный запуск»).

## Где что менять

| Задача | Файл(ы) |
| --- | --- |
| Тиры качества, ёмкость частиц, число огней, палитры | `src/config.js` |
| Адаптивный масштаб рендера (DPR, 0.6–1.0 по FPS) | `src/quality.js` |
| Небо: звёзды, Млечный путь, облака, луна, сияние, подсветка залпами | `src/sky.js` |
| Город: дома, окна, крыши, башня с часами, набережная, фонари, гирлянды | `src/city.js` |
| Лёд и отражения, снежный берег, ели, снегопад, искры | `src/terrain.js` |
| Пост-обработка: bloom → AgX → FXAA + грейд + виньетка + зерно | `src/post.js` |
| Частицы: шейдеры, кольцевой буфер, `spawn/resize/dispose` | `src/fireworks/particles.js` |
| Типы залпов, ракета, финал, текстовые искры, палитры | `src/fireworks/shells.js` |
| Растеризация своего слова в облако точек | `src/fireworks/text.js` |
| Сцена, камера, свет, запуск, финал, авто-режим, `window.__salute` | `src/main.js` |
| Звук (Web Audio, без файлов) | `src/audio.js` |
| Telegram WebApp (BackButton, haptics, события, пауза) | `src/telegram.js` |
| HUD: чипы, кнопки, модалки, idle-затемнение, лоадер | `src/ui.js`, `index.html`, `style.css` |
| Сборка | `build.mjs` |

## Архитектура в двух словах

- `src/main.js` собирает сцену: `createSky()`, `createCity()`, `createTerrain()`, `ParticleSystem`, пул `PointLight` (4 desktop / 3 lowPower) и `createPost()`.
- Камера и безопасное небо (`src/main.js`): `frameCamera(aspect)` интерполирует ключевые кадры `CAMERA_PORTRAIT` (вертикаль) и `CAMERA_DESKTOP` (альбом/16:9); `updateSkyBounds()` каждый кадр проецирует шпиль, крыши и HUD в `skyZone` (доли экрана от левого верхнего угла). Из `skyZone` берут координаты `launchWord()`, `randomAutoTarget()`, `screenToSky()` и финальные события (`u ∈ [-1,1]`, `v ∈ [0,1]`).
- Залпы: `launchShell(type, target, time, palette, cameraBasis)` в `shells.js` возвращает массив частиц и `burstTime`. Плоские формы (кольцо, сердце, звезда, снежинка, спираль) строятся в базисах right/up/forward камеры с наклоном 8–15°. Частица пишется в кольцевой буфер `ParticleSystem` (`t0 = time + flight` для залпа, `t0 = time` для ракеты). В шейдере частица живёт аналитически: drag + gravity + ветер + турбулентность (обе точки трейла); трейл — вытянутый билборд между `t` и `t - trail`. Атрибуты: `aP0,aV0,aT(3),aColor,aColor2,aParams(4),aExtra(4: flicker,twinkle,heat,snap),aFade(2: fadeStart,drift)`.
- Активные залпы дают свет: `updateLights()` с мягкой нормировкой суммы раскладывает самые яркие по слотам `slotLights`, обновляет `PointLight` (радиус 86/72, `LIGHT_GAIN = 1900`) и передаёт те же позиции/цвета/мощность в юниформы `sky` и `terrain` (лёд). Запуск ракеты даёт слабый тёплый импульс на старте.
- Небо (`src/sky.js`): один купол-шейдер на сфере 520; процедурные `DataTexture` (256/128 тайловый шум, 96 текстура луны) генерируются один раз. В шейдере 3 слоя звёзд (кресты-блики только desktop), Млечный путь, луна с мариями/лимбовым затемнением/двухслойным ореолом, два слоя облаков (вуаль + плотная дымка у горизонта), ленты сияния; свет залпов — узкий Mie-ореол + широкое пятно с `1 - exp(-x)` и локальная подсветка облаков. `LOW_POWER` уменьшает число слоёв, разрешение текстур и убирает третий слой звёзд/кресты.
- Погода (`src/terrain.js`): снегопад одной `InstancedBufferGeometry` в 3 слоя глубины (дальняя крупа, средние хлопья, ближнее боке) с порывами ветра и мягким круглым спрайтом; за городом — объединённый силуэт холмов и елей (`far-backdrop`), у кромки дальнего берега — дымка/позёмка.
- Отражение во льду: `reflectionScene` (копия меша неба + меш частиц с общими материалами) рендерится в `reflectionRT` половинного разрешения с основной камеры. В шейдере льда (`src/terrain.js`) берётся экранная координата, зеркалится относительно `uHorizonY` (считается в `updateHorizon()` из камеры), искажается рябью и размывается по вертикали.
- Своё слово: `sampleText()` растеризует текст в canvas (до 16 символов, uppercase, до 2 строк), выбирает ~36% точек по контуру и остальное внутри; `makeTextParticles()` раскладывает точки в плоскости экрана (right/up/forward камеры) с размером искр по высоте слова, свипом слева направо и россыпью свободных искр. На узком портрете длинная фраза автоматически переносится на две строки (`wrapWordForScreen` в `main.js`).
- Финал: `finaleTimeline(now)` возвращает список событий `{at, type, u, v, palette}` (нормализованные координаты безопасного неба) и текстовое событие; `finaleTick()` в `main.js` переводит `u, v` в мир через `skyPointFromUV()` и запускает события по мере продвижения локального времени.
- Звук: `AudioEngine` создаёт граф при первом жесте (master → compressor → destination, convolver с процедурным импульсом, ветер из шума). `launch()` — свист, `boom()` — саб + шум + щелчок + реверб, `crackle()` — треск.
- Telegram: `initTelegram()` безопасно ничего не делает вне Telegram (`!tg.initData || tg.platform === 'unknown'`), внутри — `ready/expand`, `BackButton` для модалок, `HapticFeedback`, пауза по `deactivated` и `visibilitychange`.

## Локальный запуск и отладка

```bash
npm run dev    # esbuild --watch
# или
npm run build
python3 -m http.server 8124
# открыть http://localhost:8124/
```

Отладочные хуки в консоли: `window.__salute`:

```js
__salute.state()                       // время, кадры, fps, pixelRatio, scale, курсор/ёмкость/всего частиц, lowPower, disposed
__salute.launch('heart', 0, 34, -28)   // залп в точку (x, y, z)
__salute.launchSky('heart', 0.5, 0.6, 0) // залп по координатам неба (u, v) и индексу палитры
__salute.skyBounds()                   // текущие границы безопасного неба в долях экрана
__salute.autoScreen()                  // случайная точка авто-залпа (sx, sy) в долях экрана
__salute.word('С НОВЫМ ГОДОМ')         // слово в небе
__salute.finale()                      // старт финала
__salute.advance(0.2)                  // прокрутить симуляцию без ожидания
__salute.setReflection(false)          // выключить проход отражения
__salute.capture()                     // dataURL кадра
__salute.dispose()                     // освободить ресурсы
__salute.ui.btnAuto.click()            // выключить авто-режим
__salute.quality.frozen = true         // заморозить адаптивный масштаб
```

Полезно для проверок в headless Chromium (SwiftShader): `advance()` двигает симуляцию без реального времени, а `quality.frozen = true` сохраняет чёткость скриншотов. На реальном GPU всё работает в обычном реальном времени.

## Тестирование

- `node --check app.js` после каждой сборки.
- Визуальный QA-прогон: `python scripts/visual_check.py` (нужен Playwright в окружении, это не npm-зависимость; можно `~/.local/share/scrapling/venv/bin/python scripts/visual_check.py`). Скрипт сам поднимает сервер, снимает desktop 1280×800, 1920×1080, mobile 390×844, tablet 768×1024, landscape 844×390 в состояниях покоя, залпов, слова и финала, а также галерею всех 12 залпов и слово «2027» на desktop/mobile, пишет PNG и `metrics.json` в `.cache/visual_check/` (папка не коммитится) и проверяет метрики, безопасное небо, пик частиц в финале, ночное небо (звёзды, луна, облака, сияние) и интерактив. Флаги: `--cases desktop,mobile`, `--no-gallery`, `--gallery-only`.
- Headless-прогон: загрузка без ошибок консоли, тап по canvas запускает залп, чипы меняют тип, модалки «Слово» и «?» открываются/закрываются (Escape, крестик, клик по фону), слово и финал работают, кнопка «Финал» превращается в «Стоп», звук переключается и пишется в `localStorage['salute.sound']`.
- Мобильный режим (390×844, mobile UA) включает тир `lowPower`: меньше частиц (×0.72), огней (3), снега, сеток; в портрете расширяется вертикальный FOV.
- Не забывай про `prefers-reduced-motion` (авто выключено, камера без дрейфа) и fallback `#nowebgl` при недоступном WebGL.

## Деплой

- Репозиторий: `fdorichev/Salute-Telegram`, ветка `main`, сайт: <https://fdorichev.github.io/Salute-Telegram/>.
- Публикация: GitHub Pages с источником **GitHub Actions**. Workflow `.github/workflows/deploy.yml` на каждый push в `main` (и вручную через `workflow_dispatch`) запускает `npm ci`, `npm run build`, `node --check app.js`, кладёт `index.html`, `style.css`, `app.js` и `.nojekyll` в `_site` и деплоит через `actions/deploy-pages`.
- После пуша в `main` сборка занимает минуту-две. Проверить можно `curl -s "https://fdorichev.github.io/Salute-Telegram/app.js?t=$(date +%s)" | sha1sum` и сравнить с локальным `app.js`, а статус запуска — через API `GET /repos/fdorichev/Salute-Telegram/actions/runs?per_page=1`.
- Перед пушем всегда: `npm run build && node --check app.js` и коммит обновлённого `app.js` вместе с `src/`.
- Для правки `.github/workflows/*` и настройки Pages через API токену нужен скоуп `workflow` (у текущего токена в `~/.config/opencode/github.env` есть `repo, workflow` и др.).
