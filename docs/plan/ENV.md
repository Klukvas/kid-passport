# Окружение (проба 23.12.2026)

| Что | Результат |
|---|---|
| OS | Linux x86_64, 4 CPU, 15 GB RAM, свободно 60 GB |
| Node / pnpm | 22.24.0 / 10.28.0 |
| Docker | 29.10.1; демон не запущен по умолчанию, стартует командой `dockerd` (root), pull с Docker Hub работает |
| Postgres | 16, нативно (`/usr/lib/postgresql/16/bin`), пользователь `postgres` есть |
| Xcode / iOS Simulator | нет (Linux) → iOS: «не измерено» |
| Android Emulator | нет; `/dev/kvm` отсутствует → «не измерено» |
| Maestro | не установлен; без симулятора не нужен → e2e приложения через Expo web как прокси |
| Chromium | есть (Playwright предустановлен, `/opt/pw-browsers/chromium`) |
| npm registry, expo.dev, docs.creem.io, developer.apple.com | доступны |
| zakon.rada.gov.ua | 405 на HEAD/GET через прокси — проверяется аудитором отдельно |
| GitHub `Klukvas/kid-passport` | репозитория нет или нет доступа → работа локально, без push и PR |
| gh | токен недействителен; после появления репозитория — через подключение репозитория к сессии |

Следствия: нативное (биометрия, SecureStore, push, покупки, passkey, запрет скриншотов) — «не измерено»;
вёрстка и навигация — Expo web на синтетике.
