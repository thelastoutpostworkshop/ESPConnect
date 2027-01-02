import { accessSync, realpathSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

// Checkout actions must stay under GITHUB_WORKSPACE. The app imports
// ../ESPStub from both the primary checkout and the nested Pages checkout.
const workspace = process.env.GITHUB_WORKSPACE;
const checkout = process.argv[2] ?? '.';
if (process.env.GITHUB_ACTIONS !== 'true' || !workspace ||
    !['.', 'stable-source', 'preview-source'].includes(checkout)) {
  throw Error('Expected a GitHub Actions build checkout.');
}
const source = join(workspace, '.github/espstub-source');
const project = resolve(workspace, checkout);
accessSync(join(project, 'package.json'));
accessSync(join(source, 'client/src/auto.ts'));
createRequire(join(source, 'client/package.json')).resolve('js-md5');

// Do not overwrite or follow an existing sibling. A directory junction
// works on Windows runners without symlink privileges.
const sibling = resolve(project, '../ESPStub');
symlinkSync(realpathSync(source), sibling, process.platform === 'win32' ? 'junction' : 'dir');
