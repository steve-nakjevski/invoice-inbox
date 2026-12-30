import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProblems, secretSettings } from './check-repo.mjs';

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

// Runs the script in a throwaway repository: stages `staged`, then lets `change` alter the disk.
function runOnStaged(staged, change = () => {}, name = 'my notes é.md', addOptions = []) {
    const folder = mkdtempSync(join(tmpdir(), 'check repo '));
    // Inside a git hook these variables would point git at the real repository.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    const options = { cwd: folder, env, encoding: 'utf8' };
    const file = join(folder, name);

    try {
        execFileSync('git', ['init', '--quiet'], options);
        writeFileSync(file, staged);
        execFileSync('git', ['add', ...addOptions, '--', file], options);
        change(file);

        const script = fileURLToPath(new URL('./check-repo.mjs', import.meta.url));
        return spawnSync(process.execPath, [script], options);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

const badText = 'host ' + '192.168.' + '1.20';
const expectedReport = 'my notes é.md: private network address\n';

test('checks the staged content when the file was cleaned on disk', () => {
    const result = runOnStaged(badText, (file) => writeFileSync(file, 'clean'));

    assert.equal(result.stdout, expectedReport);
    assert.equal(result.status, 1);
});

test('checks the staged content when the file was deleted from disk', () => {
    const result = runOnStaged(badText, (file) => rmSync(file));

    assert.equal(result.stdout, expectedReport);
    assert.equal(result.status, 1);
});

test('ignores changes that are not staged', () => {
    const result = runOnStaged('clean', (file) => writeFileSync(file, badText));

    assert.equal(result.stdout, '');
    assert.equal(result.status, 0);
});

const utf16le = (text) => Buffer.from('\ufeff' + text, 'utf16le');

test('checks a UTF-16 file (little-endian, as Windows PowerShell writes it)', () => {
    const result = runOnStaged(utf16le(badText));

    assert.equal(result.stdout, expectedReport);
    assert.equal(result.status, 1);
});

test('checks a UTF-16 file (big-endian)', () => {
    const result = runOnStaged(utf16le(badText).swap16());

    assert.equal(result.stdout, expectedReport);
    assert.equal(result.status, 1);
});

test('allows a clean UTF-16 file', () => {
    const result = runOnStaged(utf16le('clean'));

    assert.equal(result.stdout, '');
    assert.equal(result.status, 0);
});

test('flags a file that is not plain text', () => {
    const result = runOnStaged(Buffer.from('a\0b'));

    assert.equal(result.stdout, 'my notes é.md: not plain text, cannot be checked\n');
    assert.equal(result.status, 1);
});

test('skips known binary file types', () => {
    const result = runOnStaged(Buffer.from('a\0b'), undefined, 'logo.png');

    assert.equal(result.stdout, '');
    assert.equal(result.status, 0);
});

// Made-up settings only: no test reads a real .env.
const madeUp = 'Qx7' + 'madeUpValue42';
const checkWith = (env, path, text = '', example = '') =>
    findProblems([{ path, text }], secretSettings(env, example));

test('flags a tracked file that contains a value from .env, naming only the setting', () => {
    assert.deepEqual(checkWith(`SHARED_KEY=${madeUp}`, 'a.md', `key: ${madeUp}!`), [
        'a.md: contains the value of SHARED_KEY',
    ]);
});

test('reads .env lines with quotes, export, spaces, CRLF and comments', () => {
    const lines = [
        `A="${madeUp}"`,
        `B='${madeUp}'  # note`,
        `export C=${madeUp}`,
        `  D = ${madeUp}   `,
        `E=${madeUp} # note`,
        `F="${madeUp} with # inside"`,
        `# G=${madeUp}`,
    ];

    assert.deepEqual(secretSettings(lines.join('\r\n'), ''), [
        ...['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, value: madeUp })),
        { name: 'F', value: `${madeUp} with # inside` },
    ]);
});

test('ignores empty and short values and the values that .env.example has too', () => {
    const env = 'EMPTY=\nQUOTED=""\nPORT=18080\nSHORT=1234567\nMODEL=placeholder-model\n';

    assert.deepEqual(secretSettings(env, 'MODEL="placeholder-model"\r\n'), []);
    assert.equal(secretSettings('EIGHT=12345678', '').length, 1);
});

test('flags a value that .env.example has under another name only', () => {
    assert.equal(secretSettings(`KEY=${madeUp}`, `OTHER=${madeUp}`).length, 1);
});

test('searches file paths for .env values without printing them', () => {
    assert.deepEqual(checkWith(`KEY=${madeUp}`, `docs/${madeUp}.md`), ['docs/<KEY>.md: contains the value of KEY']);
});

test('the script compares tracked files with the .env on disk', () => {
    const result = runOnStaged(`key ${madeUp}`, (file) =>
        writeFileSync(join(dirname(file), '.env'), `SHARED_KEY=${madeUp}\r\n`),
    );

    assert.equal(result.stdout, 'my notes é.md: contains the value of SHARED_KEY\n');
    assert.equal(result.stderr, '');
    assert.equal(result.status, 1);
});

test('the script reads a UTF-16 .env', () => {
    const result = runOnStaged(`key ${madeUp}`, (file) =>
        writeFileSync(join(dirname(file), '.env'), utf16le(`SHARED_KEY=${madeUp}`)),
    );

    assert.equal(result.stdout, 'my notes é.md: contains the value of SHARED_KEY\n');
});

test('the script fails on a .env it cannot read', () => {
    const result = runOnStaged('clean', (file) =>
        writeFileSync(join(dirname(file), '.env'), Buffer.from(`K=${madeUp}`, 'utf16le')),
    );

    assert.equal(result.stdout, '.env: not plain text, cannot be checked\n');
    assert.equal(result.status, 1);
});

test('the script allows the values of the tracked .env.example', () => {
    const result = runOnStaged(
        `MODEL=placeholder-model`,
        (file) => writeFileSync(join(dirname(file), '.env'), 'MODEL=placeholder-model'),
        '.env.example',
    );

    assert.equal(result.stdout, '');
    assert.equal(result.status, 0);
});

test('flags a private key block', () => {
    for (const kind of ['', 'RSA ', 'OPENSSH ', 'ENCRYPTED ']) {
        assert.match(check('a.pem', '-----BEGIN ' + kind + 'PRIVATE KEY-----')[0], /private key/);
    }
    assert.deepEqual(check('a.pem', '-----BEGIN ' + 'PUBLIC KEY-----'), []);
});

test('flags a JSON web token', () => {
    const token = ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl'].join('.');

    assert.match(check('a.md', `Bearer ${token}`)[0], /JSON web token/);
});

test('flags GitHub tokens', () => {
    for (const prefix of ['ghp', 'gho', 'ghs', 'ghu', 'ghr']) {
        assert.match(check('a.md', prefix + '_' + 'a1'.repeat(18))[0], /GitHub token/);
    }
    assert.match(check('a.md', 'github' + '_pat_' + 'a1_'.repeat(20))[0], /GitHub token/);
});

test('treats the shared range from 100.64 to 100.127 as private', () => {
    assert.match(check('a.md', '100.' + '64.0.1')[0], /private network address/);
    assert.match(check('a.md', '100.' + '127.255.254')[0], /private network address/);
    assert.deepEqual(check('a.md', '100.' + '63.0.1 100.' + '128.0.1'), []);
});

test('flags text that only starts like UTF-16', () => {
    for (const mark of [[0xff, 0xfe], [0xfe, 0xff]]) {
        for (const text of [badText, badText + ' ', '10.' + '1.2.3']) {
            const result = runOnStaged(Buffer.concat([Buffer.from(mark), Buffer.from(text)]));

            assert.equal(result.stdout, 'my notes é.md: not plain text, cannot be checked\n', text);
        }
    }
});

test('flags UTF-16 without a byte order mark, and other bytes that are not UTF-8', () => {
    for (const content of [Buffer.from('clean', 'utf16le'), Buffer.from([0x63, 0xe9, 0x21])]) {
        assert.equal(runOnStaged(content).stdout, 'my notes é.md: not plain text, cannot be checked\n');
    }
});

test('allows UTF-16 with accents, punctuation and symbols', () => {
    assert.equal(runOnStaged(utf16le('café – “quoted” • € … 🙂')).stdout, '');
});

test('reports a workflow with a node that is not an object', () => {
    for (const node of [null, 1, 'x', []]) {
        const text = JSON.stringify({ nodes: [node] });

        assert.deepEqual(check('n8n/workflows/x.json', text), ['n8n/workflows/x.json: workflow is not valid']);
    }
    assert.match(check('n8n/workflows/x.json', 'null')[0], /not valid/);
});

test('allows density suffixes of image names', () => {
    assert.deepEqual(check('a.html', 'icon' + '@2x.png logo' + '@3x.webp a' + '@1.5x.jpg'), []);
    assert.match(check('a.md', 'someone' + '@2x.png.mail.test')[0], /e-mail address/);
});

test('allows a four-part 10.x number in a version context', () => {
    const number = '10.' + '0.1.2';
    const samples = [
        `Version="${number}"`,
        `"version": "${number}"`,
        `<AssemblyVersion>${number}</AssemblyVersion>`,
        `some-package@${number}`,
        `@${number}`,
    ];

    for (const sample of samples) {
        assert.deepEqual(check('a.md', sample), [], sample);
    }
});

test('still flags 10.x addresses, also near the word version or an @', () => {
    const number = '10.' + '0.1.2';
    const samples = [
        `http://${number}`,
        `host ${number}`,
        `${number}:8080`,
        `Version="${number}:8080"`,
        `version: ${number}/24`,
        `http://someone@${number}`,
        `ssh someone@${number}`,
        `root@${number}`,
        `someone@${number}:/srv`,
        `conversion: ${number}`,
        `version 2 runs on ${number}`,
        `Version="1.0" host="${number}"`,
    ];

    for (const sample of samples) {
        assert.deepEqual(check('a.md', sample), ['a.md: private network address'], sample);
    }
    assert.match(check('a.md', 'version: ' + '192.168.' + '1.20')[0], /private network address/);
});

test('refuses a zip archive and says why', () => {
    const result = runOnStaged(Buffer.from('PK\0'), undefined, 'a.zip');

    assert.equal(result.stdout, 'a.zip: zip archive, cannot be checked (it can hide anything)\n');
    assert.equal(result.status, 1);
});

test('skips images', () => {
    for (const name of ['a.jpg', 'a.JPEG', 'a.gif', 'a.webp']) {
        assert.equal(runOnStaged(Buffer.from([0xff, 0xd8, 0]), undefined, name).status, 0, name);
    }
});

test('reads a file added with git add -N as empty', () => {
    const result = runOnStaged(badText, undefined, undefined, ['--intent-to-add']);

    assert.equal(result.stderr, '');
    assert.equal(result.stdout, '');
    assert.equal(result.status, 0);
});

test('fails with a clear message when git has lost an object', () => {
    const id = createHash('sha1').update(`blob ${badText.length}\0${badText}`).digest('hex');

    const result = runOnStaged(badText, (file) =>
        rmSync(join(dirname(file), '.git', 'objects', id.slice(0, 2), id.slice(2))),
    );

    assert.match(result.stdout, /^Cannot check my notes é\.md: git has no object /);
    assert.equal(result.stderr, '');
    assert.equal(result.status, 1);
});

const workflowsWith = (...contents) =>
    findProblems(contents.map((content, i) => ({ path: `n8n/workflows/${'ab'[i]}.json`, text: JSON.stringify(content) })));
const one = (reason) => [`n8n/workflows/a.json: ${reason}`];

test('flags a workflow that contains pinData', () => {
    assert.deepEqual(workflowsWith({ pinData: { Start: [{ json: {} }] } }), one('workflow contains pinData'));
    assert.deepEqual(workflowsWith({ pinData: {} }), []);
});

test('flags a workflow whose meta has an instanceId', () => {
    assert.deepEqual(workflowsWith({ meta: { instanceId: 'abc' } }), one('workflow meta has an instanceId'));
    assert.deepEqual(workflowsWith({ meta: { templateCredsSetupCompleted: true } }), []);
});

test('flags a workflow that is marked active', () => {
    assert.deepEqual(workflowsWith({ active: true }), one('workflow is marked active'));
    assert.deepEqual(workflowsWith({ active: false }), []);
});

const config = (value, parameters = {}) => ({
    nodes: [
        {
            name: 'Config',
            type: 'n8n-nodes-base.set',
            parameters: { assignments: { assignments: [{ name: 'appUrl', value }] }, ...parameters },
        },
    ],
});

test('flags a Config value that is not a service name or localhost address', () => {
    const report = one('Config value that is not a service name or localhost address');
    const web = 'http:' + '//';

    for (const value of [`${web}n8n.mycompany.test/x`, `HTTPS://${'203.0.113.'}5`, `=${web}a.test`, `${web}[2001:db8::1]`]) {
        assert.deepEqual(workflowsWith(config(value)), report, value);
    }
    assert.deepEqual(workflowsWith(config('x', { options: { other: [`see ${web}a.test`] } })), report);
    for (const value of [`${web}api:8080/path.json`, 'http://localhost:5678', 'https://127.0.0.1', 'a.b', 5, true]) {
        assert.deepEqual(workflowsWith(config(value)), [], String(value));
    }
});

const reader = (changes = {}) => ({
    nodes: [
        {
            id: '1',
            name: 'Read invoice',
            type: 'n8n-nodes-base.httpRequest',
            typeVersion: 4,
            position: [0, 0],
            parameters: { url: 'x', options: { timeout: 1 } },
            credentials: { api: { id: '1', name: 'Key' } },
            retryOnFail: true,
            maxTries: 2,
            waitBetweenTries: 5000,
            ...changes,
        },
    ],
});

test('flags two workflows whose "Read invoice" nodes differ', () => {
    const report = ['n8n/workflows/b.json: "Read invoice" node differs from n8n/workflows/a.json'];
    const changes = [
        { type: 'other' },
        { typeVersion: 5 },
        { parameters: { url: 'y' } },
        { credentials: { api: { id: '2', name: 'Key' } } },
        { retryOnFail: false },
        { maxTries: 3 },
        { waitBetweenTries: 1 },
        { onError: 'continueRegularOutput' },
    ];

    for (const change of changes) {
        assert.deepEqual(workflowsWith(reader(), reader(change)), report, JSON.stringify(change));
    }
});

test('ignores id, position and key order of "Read invoice" nodes', () => {
    const moved = reader({ id: '2', position: [5, 5], parameters: { options: { timeout: 1 }, url: 'x' } });

    assert.deepEqual(workflowsWith(reader(), moved), []);
});

test('flags Config addresses that only look local', () => {
    const web = 'http:' + '//';
    const samples = [
        `=${web}{{ 'n8n.mycompany.test' }}`,
        `=${web}api{{ '.mycompany.test' }}`,
        `${web}localhost/,${web}n8n.mycompany.test`,
        `${web}api;${web}n8n.mycompany.test`,
        `${web}user:pass@api`,
        `${web}user@localhost`,
    ];

    for (const value of samples) {
        assert.deepEqual(workflowsWith(config(value)), one('Config value that is not a service name or localhost address'), value);
    }
    for (const value of [`${web}api,${web}my_api-2;${web}localhost`, `=${web}api:8080/{{ $json.id }}`]) {
        assert.deepEqual(workflowsWith(config(value)), [], value);
    }
});

test('accepts "@10.x" as a version only after a package or after nothing', () => {
    const number = '10.' + '0.1.2';

    for (const sample of [`@${number}`, `use @${number}`, `some-pkg@${number}`, `@scope/pkg@${number}`,
        `npm lodash@${number}`, `npm i lodash@${number}`, `yarn add lodash@${number}`, `npm install -g lodash@${number}`]) {
        assert.deepEqual(check('a.md', sample), [], sample);
    }
    for (const sample of [`connect as sam@${number}`, `sam@${number} -p 22`, `lodash@${number}`,
        `ssh build-box@${number}`, `http://my-user@${number}`, `//sam@${number}`, `josé@${number}`]) {
        assert.deepEqual(check('a.md', sample), ['a.md: private network address'], sample);
    }
});

test('does not read a version context across a line break', () => {
    const number = '10.' + '0.1.2';

    for (const sample of [`version:\n${number}`, `version\r\n= ${number}`, `"version": \n"${number}"`]) {
        assert.deepEqual(check('a.md', sample), ['a.md: private network address'], sample);
    }
    assert.deepEqual(check('a.md', `version:\t"${number}"`), []);
});

test('reads quoted .env values with escapes, and "NAME: value" lines', () => {
    const lines = [`A="ab\\"${madeUp}"`, `B="ab\\\\${madeUp}" # note`, `C='ab\\'${madeUp}'`, `D: ${madeUp}`, `export E : "${madeUp}"`];

    assert.deepEqual(secretSettings(lines.join('\n'), ''), [
        { name: 'A', value: `ab"${madeUp}` },
        { name: 'B', value: `ab\\${madeUp}` },
        { name: 'C', value: `ab'${madeUp}` },
        { name: 'D', value: madeUp },
        { name: 'E', value: madeUp },
    ]);
});

test('finds a value in its JSON form too', () => {
    const value = `a"b\\${madeUp}`;
    const secrets = [{ name: 'KEY', value }];
    const text = JSON.stringify({ key: value });

    assert.deepEqual(findProblems([{ path: 'a.json', text }], secrets), ['a.json: contains the value of KEY']);
    assert.deepEqual(findProblems([{ path: JSON.stringify(value).slice(1, -1), text: '' }], secrets), [
        '<KEY>: contains the value of KEY',
    ]);
});

test('searches package-lock.json for .env values only', () => {
    const text = `${madeUp} ${'192.168.' + '1.20'}`;

    assert.deepEqual(checkWith(`KEY=${madeUp}`, 'web/package-lock.json', text), [
        'web/package-lock.json: contains the value of KEY',
    ]);
});

test('the script reads package-lock.json', () => {
    const result = runOnStaged(
        `key ${madeUp}`,
        (file) => writeFileSync(join(dirname(file), '.env'), `KEY=${madeUp}`),
        'package-lock.json',
    );

    assert.equal(result.stdout, 'package-lock.json: contains the value of KEY\n');
});
