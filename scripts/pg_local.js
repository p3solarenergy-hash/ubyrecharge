// Sobe um Postgres 16 temporario (em os.tmpdir) para os testes de SQL. Nao toca em nenhum banco real.
// Uso: const { startPg, pgDisponivel } = require('./pg_local'); const pg = await startPg(); pg.sql('select 1'); pg.stop();
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BIN = '/usr/lib/postgresql/16/bin';
const PORT = 54329;

const pgDisponivel = () => ['initdb', 'pg_ctl', 'postgres'].every(b => fs.existsSync(path.join(BIN, b)));

async function startPg() {
  if (!pgDisponivel()) throw new Error(`Postgres 16 nao encontrado em ${BIN}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uby-pg-'));
  const data = path.join(dir, 'data');
  // O postgres se recusa a rodar como root: nesse caso roda como "nobody".
  const root = typeof process.getuid === 'function' && process.getuid() === 0;
  let run;
  if (root) {
    const uid = Number(execFileSync('id', ['-u', 'nobody']).toString());
    const gid = Number(execFileSync('id', ['-g', 'nobody']).toString());
    fs.chmodSync(dir, 0o755);
    fs.chownSync(dir, uid, gid);
    const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
    run = (bin, args) => execFileSync('su', ['nobody', '-s', '/bin/sh', '-c', [path.join(BIN, bin), ...args].map(q).join(' ')], { stdio: 'pipe' });
  } else {
    run = (bin, args) => execFileSync(path.join(BIN, bin), args, { stdio: 'pipe' });
  }
  const stop = () => {
    try { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); } catch (e) { /* ja parado */ }
    fs.rmSync(dir, { recursive: true, force: true });
  };
  try {
    run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale']);
    run('pg_ctl', ['-D', data, '-w', '-l', path.join(dir, 'pg.log'),
      '-o', `-p ${PORT} -c listen_addresses='' -c unix_socket_directories='${dir}' -c fsync=off`, 'start']);
  } catch (e) {
    stop();
    throw new Error(`falha ao subir o Postgres: ${e.stderr || e.message}`);
  }
  const psql = fs.existsSync(path.join(BIN, 'psql')) ? path.join(BIN, 'psql') : 'psql';
  const sql = text => execFileSync(psql, ['-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-h', dir, '-p', String(PORT), '-U', 'postgres', '-d', 'postgres', '-q'],
    { input: text, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  return { sql, stop, dir };
}

module.exports = { startPg, pgDisponivel };
