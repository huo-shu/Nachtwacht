// 六作已归档到 archive/：解析路径时先找根目录，再找 archive/，
// 这样验收脚本的文件清单不用到处改成 'archive/xxx.html'，归档前归档后都能跑。
import fs from 'node:fs';
import path from 'node:path';

export function gamePath(root, file) {
  const atRoot = path.join(root, file);
  if (fs.existsSync(atRoot)) return atRoot;
  const inArchive = path.join(root, 'archive', file);
  if (fs.existsSync(inArchive)) return inArchive;
  return atRoot;                 // 交给调用方按"不存在"处理
}

// 截图文件名一律取 basename，避免 archive/g1-line.html 变成 archive/g1-line
export const shotName = file => path.basename(file, '.html');
