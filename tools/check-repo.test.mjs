import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProblems } from './check-repo.mjs';

// Bad samples are built from parts so that this file passes the check itself.
const check = (path, text = '') => findProblems([{ path, text }]);
const workflow = (credential) =>
    JSON.stringify({ nodes: [{ name: 'Read mail', credentials: { imap: credential } }] });

test('flags a private network address', () => {
    assert.match(check('a.md', 'http://' + '192.168.' + '1.20:5678')[0], /private network address/);
});

test('flags 10.x and 172.16-31.x too', () => {
    assert.match(check('a.md', 'host ' + '10.' + '0.0.5.')[0], /private network address/);
    assert.match(check('a.md', '172.' + '16.0.1')[0], /private network address/);
    assert.match(check('a.md', '172.' + '31.255.254')[0], /private network address/);
});

test('allows localhost, 127.0.0.1 and service names', () => {
    assert.deepEqual(check('a.yml', 'http://api:8080 http://localhost:5678 127.0.0.1'), []);
});

test('allows addresses just outside the private ranges', () => {
    assert.deepEqual(check('a.md', '172.' + '15.0.1 172.' + '32.0.1 110.' + '0.0.1'), []);
});

test('flags a key-looking value', () => {
    assert.match(check('a.json', 'sk-' + 'ant-' + 'x'.repeat(24))[0], /API key/);
});

test('flags a tracked .env file', () => {
    assert.match(check('.env')[0], /must not be committed/);
    assert.match(check('web/.env.local')[0], /must not be committed/);
});

test('allows .env.example', () => {
    assert.deepEqual(check('.env.example', 'DEMO_USER_EMAIL=demo@example.com'), []);
});

test('flags credential data in an n8n workflow', () => {
    const text = workflow({ id: '1', name: 'Mailbox', data: 'abc' });

    assert.match(check('n8n/workflows/x.json', text)[0], /credential data/);
});

test('allows a credential reference in an n8n workflow', () => {
    assert.deepEqual(check('n8n/workflows/x.json', workflow({ id: '1', name: 'Mailbox' })), []);
});

test('flags an n8n workflow that is not valid JSON', () => {
    assert.match(check('n8n/workflows/x.json', '{')[0], /not valid JSON/);
});

test('flags a real-looking e-mail address', () => {
    assert.match(check('a.md', 'someone' + '@' + 'mail.test')[0], /e-mail address/);
    assert.match(check('a.md', 'someone' + '@' + 'example.com.mail.test')[0], /e-mail address/);
});

test('allows example e-mail addresses', () => {
    const text = 'a@example.com b@example.org c@example.net d@supplier.example';

    assert.deepEqual(check('a.md', text), []);
});

test('reports each problem as "path: reason" without the value', () => {
    const address = '192.168.' + '1.20';

    const problems = check('docs/a.md', address);

    assert.deepEqual(problems, ['docs/a.md: private network address']);
});
