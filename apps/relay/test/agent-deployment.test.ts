import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const deployment = resolve('../../deploy/siena');
describe('Agent VPS deployment regression', () => {
  it.each([false, true])('update wrapper reads the documented env file, with domain override=%s', domain => {
    const root = mkdtempSync(join(tmpdir(), 'siena-deploy-'));
    try {
      const dir = join(root, 'deploy/siena'), bin = join(root, 'bin'), log = join(root, 'commands');
      mkdirSync(dir, { recursive: true }); mkdirSync(bin);
      writeFileSync(join(dir, '.env'), domain ? 'SIENA_DOMAIN=example.test\n' : 'SIENA_AGENT_ENABLED=1\n');
      writeFileSync(join(dir, 'update.sh'), readFileSync(join(deployment, 'update.sh')));
      writeFileSync(join(bin, 'docker'), '#!/bin/sh\n[ "$1" = info ] && exit 0\nprintf "%s\\n" "$*" >> "$SIENA_TEST_COMMAND_LOG"\n', { mode: 0o700 });
      writeFileSync(join(bin, 'git'), '#!/bin/sh\n[ "$1" = log ] && echo fixture\nexit 0\n', { mode: 0o700 });
      const result = spawnSync('sh', [join(dir, 'update.sh')], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SIENA_TEST_COMMAND_LOG: log }, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      const commands = readFileSync(log, 'utf8').trim().split('\n');
      expect(commands).toHaveLength(2);
      for (const command of commands) {
        expect(command).toContain('compose --env-file deploy/siena/.env -f deploy/siena/docker-compose.yml');
        expect(command.includes('docker-compose.nginx-proxy.yml')).toBe(domain);
      }
      expect(commands[0]).toContain('up -d --build'); expect(commands[1]).toMatch(/ ps$/);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('forwards Agent before API denial using existing authenticated relay proxy, including SSE', () => {
    const nginx = readFileSync(join(deployment, 'nginx.conf'), 'utf8');
    const agent = nginx.match(/location \/api\/agent\/ \{([^}]+)\}/)?.[1];
    expect(agent).toBeDefined(); expect(nginx.indexOf('location /api/agent/')).toBeLessThan(nginx.indexOf('location /api/ {'));
    expect(agent).toContain('siena-relay-proxy.conf'); expect(agent).toContain('proxy_buffering off'); expect(agent).toContain('proxy_read_timeout 120s');
    expect(agent).toContain('limit_req'); expect(nginx).toMatch(/location \/api\/ \{\s*return 404/);
  });
  it('passes module opt-ins and separate AI settings only to relay, without commercial FMP activation', () => {
    const compose = readFileSync(join(deployment, 'docker-compose.yml'), 'utf8');
    const web = compose.slice(0, compose.indexOf('  relay:'));
    for (const mode of ['RESEARCH', 'PORTFOLIO', 'THESIS', 'SCOUT', 'MONITORING', 'CHAT', 'ADVANCED']) {
      expect(compose).toContain(`SIENA_AGENT_${mode}_MODE: \${SIENA_AGENT_${mode}_MODE:-}`);
      expect(web).not.toContain(`SIENA_AGENT_${mode}`);
    }
    for (const key of ['AI_KEY', 'AI_MODEL', 'FAST_MODEL', 'REASONING_MODEL']) {
      expect(compose).toContain(`SIENA_AGENT_${key}: \${SIENA_AGENT_${key}:-}`);
      expect(web).not.toContain(`SIENA_AGENT_${key}`);
    }
    expect(compose).not.toContain('FMP_API_KEY:'); expect(compose).not.toContain('SIENA_AGENT_MARKET_MODE:');
  });
});
