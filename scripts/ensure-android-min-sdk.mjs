import { readFile, writeFile } from 'node:fs/promises';

const path = 'android/variables.gradle';
let gradle = await readFile(path, 'utf8');
const match = gradle.match(/(minSdkVersion\\s*=\\s*)(\\d+)/);
if (!match) throw new Error('No se encontró minSdkVersion en android/variables.gradle');
if (Number(match[2]) < 26) {
  gradle = gradle.replace(match[0], match[1] + '26');
  await writeFile(path, gradle);
}
console.log('SDK mínimo Android configurado: 26.');
