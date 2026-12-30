// Chạy trước mỗi lần build: bản mới thêm thư viện mà máy chủ chưa cài thì tự cài. Script build trên máy chủ chỉ gọi "npm run build", bản 17.3 vì vậy đã build lỗi (30/12/2026).
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const { dependencies = {}, devDependencies = {} } = JSON.parse(readFileSync('package.json', 'utf8'));
const missing = Object.keys({ ...dependencies, ...devDependencies }).filter(name => !existsSync(`node_modules/${name}/package.json`));
if (missing.length) {
  console.log(`Thiếu thư viện ${missing.join(', ')}, đang chạy npm install...`);
  // Script build đặt NODE_ENV=production thì npm bỏ qua vite, nên cài đủ cả 2 nhóm.
  const { status } = spawnSync('npm install --include=dev', { stdio: 'inherit', shell: true });
  if (status !== 0) { console.error('npm install lỗi. Kiểm tra máy chủ có ra được registry.npmjs.org không rồi chạy lại.'); process.exit(1); }
}
