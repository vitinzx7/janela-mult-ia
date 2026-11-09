import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Roda a partir de dist/test; o fonte do núcleo fica em ../../src/nucleo.
const PASTA_NUCLEO = join(__dirname, '..', '..', 'src', 'nucleo');

const PROIBIDOS: readonly [RegExp, string][] = [
  [/from\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)/, 'importa electron'],
  [/\bdocument\s*\./, 'usa document'],
  [/\bwindow\s*\./, 'usa window'],
  [/querySelector|innerHTML|innerText|textContent/, 'mexe em HTML'],
  [/from\s+['"]\.\.\/(adaptadores|janela|spike)/, 'importa camada de fora do núcleo'],
];

test('o núcleo não toca em HTML nem importa electron', () => {
  const arquivos = readdirSync(PASTA_NUCLEO).filter((nome) => nome.endsWith('.ts'));
  assert.ok(arquivos.length > 0, 'nenhum arquivo do núcleo encontrado');
  const violacoes: string[] = [];
  for (const nome of arquivos) {
    const fonte = readFileSync(join(PASTA_NUCLEO, nome), 'utf8');
    for (const [padrao, motivo] of PROIBIDOS) {
      if (padrao.test(fonte)) violacoes.push(`${nome}: ${motivo}`);
    }
  }
  assert.deepEqual(violacoes, []);
});
