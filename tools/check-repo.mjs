// Checks that no secret, private address or personal detail is about to be published.
// Run it from anywhere inside the repository: node tools/check-repo.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

function readTrackedFiles() {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const root = git('rev-parse', '--show-toplevel').trim();

    return git('-C', root, 'ls-files', '-z')
        .split('\0')
        .filter((path) => path && !skippedFiles.test(path))
        .map((path) => {
            const file = join(root, path);
            // A file deleted on disk but still tracked has no text to check.
            return { path, text: existsSync(file) ? readFileSync(file, 'utf8') : '' };
        });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const problems = findProblems(readTrackedFiles());
    if (problems.length > 0) {
        console.log(problems.join('\n'));
        process.exitCode = 1;
    }
}
