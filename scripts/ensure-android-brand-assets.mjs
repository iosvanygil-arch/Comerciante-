import { mkdir, writeFile } from 'node:fs/promises';

const foreground = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="@android:color/transparent"
        android:strokeColor="#FFD400" android:strokeWidth="6"
        android:strokeLineCap="round" android:strokeLineJoin="round"
        android:pathData="M18,22 L28,22 L36,65 L78,65 L87,35 L31,35" />
    <path android:fillColor="#FFD400" android:pathData="M45,79 m-6,0 a6,6 0,1 0,12 0 a6,6 0,1 0,-12 0" />
    <path android:fillColor="#FFD400" android:pathData="M76,79 m-6,0 a6,6 0,1 0,12 0 a6,6 0,1 0,-12 0" />
    <path android:fillColor="#FFFFFF" android:pathData="M22,16 L31,16 L34,22 L25,22 Z" />
</vector>`;
const monochrome = foreground.replaceAll('#FFD400', '#FFFFFF');
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>`;
const files = new Map([
  ['android/app/src/main/res/drawable/ic_launcher_foreground.xml', foreground],
  ['android/app/src/main/res/drawable/ic_launcher_monochrome.xml', monochrome],
  ['android/app/src/main/res/values/ic_launcher_background.xml', ['<?xml version="1.0" encoding="utf-8"?>','<resources><color name="ic_launcher_background">#08264A</color></resources>',''].join(String.fromCharCode(10))],
  ['android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', adaptive],
  ['android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', adaptive]
]);
for (const [path, content] of files) {
  await mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  await writeFile(path, content, 'utf8');
}
console.log('Icono adaptativo nativo de Tienda E-shopping aplicado para Android 8+.');
