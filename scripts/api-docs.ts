// Erzeugt API.md aus der Endpunkt-Beschreibung in server/api-catalog.ts.
//   npm run docs            (Adresse steht im Skript in package.json)
//   node scripts/api-docs.ts https://andere-adresse.example
import fs from 'node:fs';
import { markdown } from '../server/api-catalog.ts';

const origin = (process.argv[2] || process.env.PUBLIC_URL || 'https://DEINE-ADRESSE').replace(/\/+$/, '');
fs.writeFileSync(new URL('../API.md', import.meta.url), markdown(origin));
console.log(`API.md geschrieben (Adresse in den Beispielen: ${origin})`);
