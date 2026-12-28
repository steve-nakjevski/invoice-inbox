// Checks tracked files for the common ways a secret, private address or e-mail address gets published.
// Run it from anywhere inside the repository: node tools/check-repo.mjs
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skippedFiles = /(\.(pdf|png|ico|woff2)|(^|\/)package-lock\.json)$/i;
const privateAddress =
    /(?<![\d.])(10(\.\d{1,3}){3}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|192\.168(\.\d{1,3}){2})(?!\.?\d)/;
const apiKey = /sk-ant-[A-Za-z0-9_-]{20,}/;
const emailAddress = /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/g;
const exampleDomain = /^(example\.(com|org|net)|(.+\.)?example)$/i;
const environmentFile = /(^|\/)(\.env(\..+)?|[^/]*\.env)$/i;
const environmentTemplate = /(^|\/)\.env\.example$/;
const workflowFile = /^n8n\/workflows\/.+\.json$/i;

function workflowProblems(text) {
    let workflows;
    try {
        workflows = [JSON.parse(text)].flat();
    } catch {
        return ['workflow is not valid JSON'];
    }

    const hasCredentialData = workflows
        .flatMap((workflow) => workflow?.nodes ?? [])
        .flatMap((node) => Object.values(node.credentials ?? {}))
        .some((credential) => Object.keys(credential ?? {}).some((key) => key !== 'id' && key !== 'name'));

    return hasCredentialData ? ['credential data in an n8n workflow'] : [];
}

function fileProblems({ path, text }) {
    const problems = [];

    if (text.includes('\0')) {
        problems.push('not plain text, cannot be checked');
    }
    if (environmentFile.test(path) && !environmentTemplate.test(path)) {
        problems.push('environment file must not be committed');
    }
    if (privateAddress.test(text)) {
        problems.push('private network address');
    }
    if (apiKey.test(text)) {
        problems.push('looks like an API key');
    }
    if ([...text.matchAll(emailAddress)].some(([, domain]) => !exampleDomain.test(domain))) {
        problems.push('e-mail address outside the example domains');
    }
    if (workflowFile.test(path)) {
        problems.push(...workflowProblems(text));
    }

    return problems.map((reason) => `${path}: ${reason}`);
}

/** @param {{path: string, text: string}[]} files @returns {string[]} */
export function findProblems(files) {
    return files.flatMap(fileProblems);
}

// Windows PowerShell writes UTF-16 by default, which starts with a byte order mark.
function decode(content) {
    const mark = content.toString('hex', 0, 2);
    const encoding = { fffe: 'utf-16le', feff: 'utf-16be' }[mark] ?? 'utf-8';
    return new TextDecoder(encoding).decode(content);
}

// Reads what git would commit (the index), not the files on disk, which may differ.
function readTrackedFiles() {
    const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 256 * 1024 * 1024 });
    const root = git(['rev-parse', '--show-toplevel']).toString().trim();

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
        .filter(({ mode, path }) => mode !== '160000' && !skippedFiles.test(path));

    const output = git(['-C', root, 'cat-file', '--batch'], entries.map(({ object }) => `${object}\n`).join(''));

    // For each object: a "name type size" line, the content and a newline.
    let position = 0;
    return entries.map(({ object, path }) => {
        const headerEnd = output.indexOf('\n', position);
        const [, type, size] = output.toString('utf8', position, headerEnd).split(' ');
        position = headerEnd + 1;
        if (type === 'missing') {
            // A file added with "git add -N" has no content in the index yet.
            return { path, text: '' };
        }
        if (type !== 'blob') {
            throw new Error(`Cannot read ${path} (${object}) from the index.`);
        }
        const text = decode(output.subarray(position, position + Number(size)));
        position += Number(size) + 1;
        return { path, text };
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const problems = findProblems(readTrackedFiles());
    if (problems.length > 0) {
        console.log(problems.join('\n'));
        process.exitCode = 1;
    }
}
