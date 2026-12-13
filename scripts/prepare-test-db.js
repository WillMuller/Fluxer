// Prepara o banco SQLite dos testes: apaga o arquivo anterior e cria as
// tabelas a partir de prisma/schema.test.prisma. Roda sozinho antes do
// npm test (script "pretest"), então os testes não precisam de PostgreSQL.

const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const testDb = path.join(root, 'prisma', 'test.db');

for (const suffix of ['', '-journal', '-wal', '-shm']) {
  const file = testDb + suffix;
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

execSync('npx prisma db push --schema prisma/schema.test.prisma --skip-generate', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: 'file:./test.db' },
});
