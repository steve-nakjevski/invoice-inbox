// Checks tracked files for the common ways a secret, private address or e-mail address gets published,
// and the n8n workflow files for what must not be committed with them.
// Run it from anywhere inside the repository: node tools/check-repo.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skippedFiles = /\.(pdf|png|jpe?g|gif|webp|ico|woff2)$/i;
// Generated and full of addresses and hashes, so it is searched for .env values only.
const lockFile = /(^|\/)package-lock\.json$/i;
const archiveFile = /\.zip$/i;
const privateAddress =
    /(?<![\d.])(10(\.\d{1,3}){3}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|192\.168(\.\d{1,3}){2}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d{1,3}){2})(?!\.?\d)/g;
// Where a four-part number that starts with 10 is a version: after "version", or after "@" as in package@number.
const afterVersionWord = /(\b[Vv]ersion|(?<=[a-z_])Version|_version|\bVERSION|_VERSION)["']?[ \t]*[=:>][ \t]*["']?[\^~]?$/;
// "@" with nothing before it, or after what looks like a package: a name with "-" or "/", or one being installed.
const afterPackage =
    /((^|[\s"'`([{<>=:,;|])|[-\/][A-Za-z0-9._%+\/-]*|\b(npm|add|install|i)([ \t]+-[\w-]+)*[ \t]+[A-Za-z0-9._%+-]+)@$/;
// These look like a package too, but are a log-in at a host.
const afterHostLogin = /(\/\/[^\s"'/]*|\b(ssh|scp|sftp|rsync|ping)\b.*)@$/i;
const secretPatterns = [
    ['looks like an API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
    ['private key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----/],
    ['looks like a JSON web token', /eyJ[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}/],
    ['looks like a GitHub token', /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/],
];
const emailAddress = /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/g;
const exampleDomain = /^(example\.(com|org|net)|(.+\.)?example)$/i;
// The end of an image name such as icon@2x.png.
const densitySuffix = /^\d(\.\d)?x\.(png|jpe?g|gif|webp|svg|avif)$/i;
const environmentFile = /(^|\/)(\.env(\..+)?|[^/]*\.env)$/i;
const environmentTemplate = /(^|\/)\.env\.example$/;
const workflowFile = /^n8n\/workflows\/.+\.json$/i;
// What an English text holds. Other bytes read as UTF-16 turn into characters outside these ranges.
const utf16Text = /^[\t\n\f\r\x20-\x7e\xa0-\u024f\u2000-\u2bff\ufe0f\u{1f000}-\u{1faff}]*$/u;
const shortestSecret = 8;

// Between double quotes Compose reads these escapes, between single quotes only an escaped quote.
const unescape = (value, quote) =>
    quote === '"'
        ? value.replace(/\\(["\\$nrt])/g, (_, character) => ({ n: '\n', r: '\r', t: '\t' })[character] ?? character)
        : value.replaceAll("\\'", "'");

/** @returns {[string, string][]} the name and value of each setting in the text of an .env file */
function readSettings(text) {
    return text.split(/\r?\n/).flatMap((line) => {
        const [, name, rest] = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*[=:]\s*(.*)$/) ?? [];
        if (!name) {
            return [];
        }
        const [, quote, quoted] = rest.match(/^(["'])((?:\\.|(?!\1)[^\\])*)\1/) ?? [];
        return [[name, quote ? unescape(quoted, quote) : rest.replace(/(^|\s+)#.*$/, '').trim()]];
    });
}

/**
 * The settings of .env whose values no tracked file may contain.
 * @returns {{name: string, value: string}[]}
 */
export function secretSettings(environment, template) {
    const placeholders = new Map(readSettings(template));
    return readSettings(environment)
        .filter(([name, value]) => value.length >= shortestSecret && value !== placeholders.get(name))
        .map(([name, value]) => ({ name, value }));
}

// A value as it is, and as it stands in a JSON file.
const formsOf = (value) => [value, JSON.stringify(value).slice(1, -1)];
const containsValue = (text, value) => formsOf(value).some((form) => text.includes(form));

// A path may itself contain a secret value, so it is never printed as it is.
function redact(text, secrets) {
    return secrets
        .flatMap(({ name, value }) => formsOf(value).map((form) => ({ name, form })))
        .sort((a, b) => b.form.length - a.form.length)
        .reduce((result, { name, form }) => result.replaceAll(form, `<${name}>`), text);
}

function isVersionNumber(text, { 0: address, index }) {
    const before = text.slice(Math.max(0, index - 100), index);
    const after = text.charAt(index + address.length);
    if (!address.startsWith('10.') || after === ':' || after === '/') {
        return false;
    }
    return afterVersionWord.test(before) || (afterPackage.test(before) && !afterHostLogin.test(before));
}

const hasPrivateAddress = (text) => [...text.matchAll(privateAddress)].some((match) => !isVersionNumber(text, match));

const hasEmailAddress = (text) =>
    [...text.matchAll(emailAddress)].some(([, domain]) => !exampleDomain.test(domain) && !densitySuffix.test(domain));

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const isWorkflow = (value) =>
    isObject(value) && (value.nodes === undefined || (Array.isArray(value.nodes) && value.nodes.every(isObject)));

/** @returns the workflows in the file, or null when it does not hold workflows. */
function parseWorkflows(text) {
    const workflows = [JSON.parse(text)].flat();
    return workflows.every(isWorkflow) ? workflows : null;
}

const nodesOf = (workflows) => workflows.flatMap((workflow) => workflow.nodes ?? []);

function stringsIn(value) {
    if (typeof value === 'string') {
        return [value];
    }
    return typeof value === 'object' && value !== null ? Object.values(value).flatMap(stringsIn) : [];
}

// A Compose service name has no dot. An address that cannot be read, or that holds a log-in, is not local.
function isLocalAddress(address) {
    if (!URL.canParse(address)) {
        return false;
    }
    const { hostname, username, password } = new URL(address);
    return !username && !password && (hostname === '127.0.0.1' || /^[A-Za-z0-9_-]+$/.test(hostname));
}

// In a list of addresses each one is judged, without the separator that follows it.
const hasOutsideAddress = (node) =>
    stringsIn(node.parameters)
        .flatMap((value) => value.match(/https?:\/\/(?:(?!https?:\/\/)[^\s"'`<>])*/gi) ?? [])
        .some((address) => !isLocalAddress(address.replace(/[,;|]+$/, '')));

const workflowRules = [
    [
        'credential data in an n8n workflow',
        (workflow) =>
            (workflow.nodes ?? [])
                .flatMap((node) => Object.values(node.credentials ?? {}))
                .some((credential) => Object.keys(credential ?? {}).some((key) => key !== 'id' && key !== 'name')),
    ],
    ['workflow contains pinData', (workflow) => Object.keys(workflow.pinData ?? {}).length > 0],
    ['workflow meta has an instanceId', (workflow) => workflow.meta?.instanceId !== undefined],
    ['workflow is marked active', (workflow) => workflow.active === true],
    [
        'Config value that is not a service name or localhost address',
        (workflow) => (workflow.nodes ?? []).some((node) => node.name === 'Config' && hasOutsideAddress(node)),
    ],
];

function workflowProblems(text) {
    let workflows;
    try {
        workflows = parseWorkflows(text);
    } catch {
        return ['workflow is not valid JSON'];
    }
    if (!workflows) {
        return ['workflow is not valid'];
    }
    return workflowRules.filter(([, broken]) => workflows.some(broken)).map(([reason]) => reason);
}

// The same value gives the same text, whatever the order of its keys.
const canonical = (value) =>
    JSON.stringify(value, (key, item) => (isObject(item) ? Object.fromEntries(Object.entries(item).sort()) : item));

// What makes "Read invoice" behave as it does; its id and position may differ between workflows.
function behaviour(node) {
    const { type, typeVersion, parameters, credentials } = node;
    const { retryOnFail, maxTries, waitBetweenTries, onError, continueOnFail } = node;
    const retries = { retryOnFail, maxTries, waitBetweenTries, onError, continueOnFail };
    return canonical({ type, typeVersion, parameters, credentials, ...retries });
}

function readInvoiceProblems(files, secrets) {
    const nodes = files
        .filter(({ path }) => workflowFile.test(path))
        .flatMap(({ path, text }) => {
            let workflows;
            try {
                workflows = parseWorkflows(text);
            } catch {
                return []; // Reported by workflowProblems.
            }
            return nodesOf(workflows ?? [])
                .filter((node) => node.name === 'Read invoice')
                .map((node) => ({ path: redact(path, secrets), behaviour: behaviour(node) }));
        });
    const [first] = nodes;

    return nodes
        .filter((node) => node.behaviour !== first.behaviour)
        .map(({ path }) => `${path}: "Read invoice" node differs from ${first.path}`);
}

function contentProblems(path, text) {
    const problems = [];

    if (lockFile.test(path)) {
        return problems;
    }
    if (environmentFile.test(path) && !environmentTemplate.test(path)) {
        problems.push('environment file must not be committed');
    }
    if (hasPrivateAddress(text)) {
        problems.push('private network address');
    }
    problems.push(...secretPatterns.filter(([, pattern]) => pattern.test(text)).map(([reason]) => reason));
    if (hasEmailAddress(text)) {
        problems.push('e-mail address outside the example domains');
    }
    if (workflowFile.test(path)) {
        problems.push(...workflowProblems(text));
    }

    return problems;
}

function fileProblems({ path, text, unreadable }, secrets) {
    let problems;
    if (archiveFile.test(path)) {
        problems = ['zip archive, cannot be checked (it can hide anything)'];
    } else if (skippedFiles.test(path)) {
        problems = [];
    } else {
        const notText = unreadable || text.includes('\0');
        problems = [...(notText ? ['not plain text, cannot be checked'] : []), ...contentProblems(path, text)];
    }
    const found = secrets.filter(({ value }) => containsValue(path, value) || containsValue(text, value));
    problems.push(...found.map(({ name }) => `contains the value of ${name}`));

    return problems.map((reason) => `${redact(path, secrets)}: ${reason}`);
}

/**
 * @param {{path: string, text: string, unreadable?: boolean}[]} files
 * @param {{name: string, value: string}[]} secrets
 * @returns {string[]}
 */
export function findProblems(files, secrets = []) {
    return [...files.flatMap((file) => fileProblems(file, secrets)), ...readInvoiceProblems(files, secrets)];
}

// Windows PowerShell writes UTF-16 by default, which starts with a byte order mark.
function decode(content) {
    const mark = content.toString('hex', 0, 2);
    const encoding = { fffe: 'utf-16le', feff: 'utf-16be' }[mark] ?? 'utf-8';
    try {
        const text = new TextDecoder(encoding, { fatal: true }).decode(content);
        return { text, unreadable: encoding !== 'utf-8' && !utf16Text.test(text) };
    } catch {
        // Still searched as far as it can be read.
        return { text: new TextDecoder(encoding).decode(content), unreadable: true };
    }
}

const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 256 * 1024 * 1024 });

// Reads what git would commit (the index), not the files on disk, which may differ.
function readTrackedFiles(root) {
    // Each entry is "mode object stage<TAB>path". Mode 160000 is a submodule, which has no content.
    const entries = git(['-C', root, 'ls-files', '-z', '--stage'])
        .toString()
        .split('\0')
        .filter(Boolean)
        .map((entry) => {
            const tab = entry.indexOf('\t');
            const [mode, object] = entry.slice(0, tab).split(' ');
            return { mode, object, path: entry.slice(tab + 1) };
        })
        .filter(({ mode }) => mode !== '160000');
    // Of binary files and archives only the path is checked.
    const isRead = ({ path }) => !skippedFiles.test(path) && !archiveFile.test(path);

    const wanted = entries.filter(isRead).map(({ object }) => `${object}\n`);
    const output = git(['-C', root, 'cat-file', '--batch'], wanted.join(''));

    // For each object: a "name type size" line, the content and a newline.
    let position = 0;
    return entries.map((entry) => {
        const { object, path } = entry;
        if (!isRead(entry)) {
            return { path, text: '' };
        }
        const headerEnd = output.indexOf('\n', position);
        const [, type, size] = output.toString('utf8', position, headerEnd).split(' ');
        position = headerEnd + 1;
        if (type === 'missing') {
            // A file added with "git add -N" points at the empty object, which git may not have stored.
            if (object === git(['-C', root, 'hash-object', '--stdin'], '').toString().trim()) {
                return { path, text: '' };
            }
            throw new Error(`Cannot check ${path}: git has no object ${object} for it. Run "git fsck".`);
        }
        if (type !== 'blob') {
            throw new Error(`Cannot read ${path} (${object}) from the index.`);
        }
        const file = { path, ...decode(output.subarray(position, position + Number(size))) };
        position += Number(size) + 1;
        return file;
    });
}

// The .env on disk, which is never committed. There is none in CI.
function readEnvironment(root) {
    try {
        return decode(readFileSync(join(root, '.env')));
    } catch (error) {
        if (error.code === 'ENOENT') {
            return { text: '', unreadable: false };
        }
        throw error;
    }
}

function checkRepository() {
    const root = git(['rev-parse', '--show-toplevel']).toString().trim();
    const environment = readEnvironment(root);
    if (environment.unreadable || environment.text.includes('\0')) {
        return ['.env: not plain text, cannot be checked'];
    }

    // The placeholders come from the tracked .env.example, so they are known only after reading the files.
    let secrets = secretSettings(environment.text, '');
    try {
        const files = readTrackedFiles(root);
        const template = files.find(({ path }) => path === '.env.example')?.text ?? '';
        secrets = secretSettings(environment.text, template);
        return findProblems(files, secrets);
    } catch (error) {
        return [redact(error.message, secrets)];
    }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const problems = checkRepository();
    if (problems.length > 0) {
        console.log(problems.join('\n'));
        process.exitCode = 1;
    }
}
