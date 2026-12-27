# Сборка Grand Parking

Нужен Node.js 22.12+. Все команды выполняются из корня проекта, если не сказано иное.

> Модель Ferrari/GT Concept, HDR-окружение и Draco-декодер загружаются из интернета
> (GitHub, gstatic). Нативным сборкам нужен интернет; Priora, M5 F90 (`m5_f90.glb`), CLS 63, Supra Mk4 и Porsche 911 лежат в `public/models`
> (копируются в `dist/models`); если рядом со страницей их нет, берётся копия из репозитория GitHub.

## Веб (Vercel)

```bash
npm install
npm run build        # результат: dist/index.html
```
Vercel: Framework `Vite`, Build Command `npm run build`, Output Directory `dist`.

## Мультиплеер

Сигналинг идёт через публичные MQTT-брокеры по WSS (EMQX, HiveMQ, Mosquitto). Состояние машин
каждый игрок публикует в `grand-parking/v1/<код>/state` сразу после входа (~13 Гц). Гость сразу
синхронизируется через MQTT, а WebRTC (данные и голос) поднимается в фоне и перехватывает поток.
Микрофон работает только по HTTPS или на localhost.
Свой TURN-сервер (необязательно): скопируйте `.env.example` в `.env`, заполните
`VITE_TURN_URL`, `VITE_TURN_USER`, `VITE_TURN_PASS` и пересоберите проект.

## Android (APK)

Требуется Android Studio с Android SDK и JDK 21.

```bash
npm install
npm install @capacitor/core@8 @capacitor/android@8
npm install -D @capacitor/cli@8
npm run build
npx cap add android                  # один раз
node scripts/native-landscape.mjs    # альбомная ориентация
npx cap sync android
cd android && ./gradlew assembleDebug    # Windows: gradlew.bat assembleDebug
```
APK: `android/app/build/outputs/apk/debug/app-debug.apk`.
Для магазина: `npx cap open android` → Build → Generate Signed App Bundle / APK.

## iOS (IPA)

Требуются macOS, Xcode 26+ и учётная запись Apple Developer.

```bash
npm install
npm install @capacitor/core@8 @capacitor/ios@8
npm install -D @capacitor/cli@8
npm run build
npx cap add ios                      # один раз
node scripts/native-landscape.mjs
npx cap sync ios
npx cap open ios
```
В Xcode: App → Signing & Capabilities → выберите Team, затем Product → Archive → Distribute App.

То же из терминала (замените `TEAMID`; `ExportOptions.plist` Xcode создаёт при первом экспорте):

```bash
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/App.xcarchive \
  DEVELOPMENT_TEAM=TEAMID -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath build/App.xcarchive \
  -exportOptionsPlist ExportOptions.plist -exportPath build/ipa
```

## Windows (EXE)

Собирать лучше на Windows.

```bash
npm install
npm run build
cd desktop
npm install
npm start          # проверить в окне (F11 — полный экран)
npm run dist       # desktop/release/GrandParking-portable-*.exe и -setup-*.exe
```

## После изменений в игре

`npm run build`, затем `npx cap sync` (мобильные) или `npm run dist` в `desktop/` (Windows).
