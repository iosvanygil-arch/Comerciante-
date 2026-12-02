import { mkdir, readFile, writeFile } from 'node:fs/promises';

const foreground = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="512" android:viewportHeight="512">
    <path android:fillColor="@android:color/transparent" android:strokeColor="#FFD400"
        android:strokeWidth="27" android:strokeLineCap="round" android:strokeLineJoin="round"
        android:pathData="M84,115 L140,115 L182,325 L392,325 L435,177 L159,177" />
    <path android:fillColor="#FFD400" android:pathData="M218,356 m-26,0 a26,26 0,1 0,52 0 a26,26 0,1 0,-52 0" />
    <path android:fillColor="#FFD400" android:pathData="M354,356 m-26,0 a26,26 0,1 0,52 0 a26,26 0,1 0,-52 0" />
    <path android:fillColor="@android:color/transparent" android:strokeColor="#FFFFFF"
        android:strokeWidth="18" android:strokeLineCap="round"
        android:pathData="M202,212 L392,212" />
</vector>`;
const monochrome = foreground.replaceAll('#FFD400', '#FFFFFF').replaceAll('#FFFFFF', '#FFFFFF');
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>`;
const files = new Map([
  ['android/app/src/main/res/drawable/ic_launcher_foreground.xml', foreground],
  ['android/app/src/main/res/drawable/ic_launcher_monochrome.xml', monochrome],
  ['android/app/src/main/res/values/ic_launcher_background.xml', '<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">#001D50</color><color name="splash_background">#EAF4FF</color></resources>\n'],
  ['android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', adaptive],
  ['android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', adaptive]
]);
for (const [path, content] of files) {
  await mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  await writeFile(path, content, 'utf8');
}

const stylesPath = 'android/app/src/main/res/values/styles.xml';
let styles = await readFile(stylesPath, 'utf8');
const start = styles.indexOf('<style name="AppTheme.NoActionBar"');
const end = start >= 0 ? styles.indexOf('</style>', start) : -1;
if (start < 0 || end < 0) throw new Error('No se encontró AppTheme.NoActionBar; se cancela para no generar una APK con splash incorrecto.');
let themeBlock = styles.slice(start, end);
const items = [
  '<item name="android:windowSplashScreenBackground">@color/splash_background</item>',
  '<item name="android:windowSplashScreenAnimatedIcon">@drawable/ic_launcher_foreground</item>',
  '<item name="android:windowSplashScreenIconBackgroundColor">@color/splash_background</item>'
];
for (const item of items) if (!themeBlock.includes(item)) themeBlock += '\n        ' + item;
styles = styles.slice(0, start) + themeBlock + styles.slice(end);
await writeFile(stylesPath, styles, 'utf8');
console.log('Icono oficial de Tienda E-shopping y pantalla nativa de arranque configurados.');
