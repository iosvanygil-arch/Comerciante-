import { readFile, writeFile } from 'node:fs/promises';

const path = 'android/app/src/main/AndroidManifest.xml';
let xml = await readFile(path, 'utf8');
if (!xml.includes('android.permission.CAMERA')) {
  const application = xml.indexOf('<application');
  if (application < 0) throw new Error('No se encontró el elemento <application> en AndroidManifest.xml');
  const newline = String.fromCharCode(10);
  xml = xml.slice(0, application) +
    '    <uses-permission android:name="android.permission.CAMERA" />' + newline +
    '    <uses-feature android:name="android.hardware.camera" android:required="false" />' + newline +
    '    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />' + newline +
    xml.slice(application);
  await writeFile(path, xml);
}
// El escáner ZXing nativo requiere Android API 26 o superior.
const gradlePath = 'android/variables.gradle';
try {
  let gradle = await readFile(gradlePath, 'utf8');
  if (/minSdkVersion\s*=\s*\d+/.test(gradle)) {
    gradle = gradle.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 26');
  } else {
    throw new Error('No se encontró minSdkVersion en variables.gradle');
  }
  await writeFile(gradlePath, gradle);
  console.log('minSdkVersion configurado en 26 para ZXing nativo');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
console.log('Permiso CAMERA configurado en AndroidManifest.xml');
