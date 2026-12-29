'use strict';

// 工程静态检查：JSON 可解析、页面/组件文件齐全、WXML 标签闭合与事件绑定、WXSS 引用、JS 语法、敏感信息
// 用法：node scripts/check-project.js

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const FUNCTIONS = path.join(ROOT, 'cloudfunctions');
const IGNORE_DIRS = ['.git', 'node_modules', 'miniprogram_npm'];
const VOID_TAGS = ['input', 'image', 'icon', 'br', 'hr', 'import', 'include', 'wxs'];

const errors = [];
const warnings = [];
const stats = { json: 0, wxml: 0, wxss: 0, js: 0, components: 0, pages: 0 };

function toRel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function err(msg) {
  errors.push(msg);
}

function warn(msg) {
  warnings.push(msg);
}

function isIgnored(absPath) {
  const rel = path.relative(ROOT, absPath);
  if (!rel || rel.startsWith('..')) return false;
  return rel.split(path.sep).some(function (part) {
    return IGNORE_DIRS.indexOf(part) >= 0;
  });
}

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (entry) {
    const abs = path.join(dir, entry.name);
    if (isIgnored(abs)) return;
    if (entry.isDirectory()) {
      walk(abs, out);
    } else {
      out.push(abs);
    }
  });
  return out;
}

function readJson(file) {
  const rel = toRel(file);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    err(rel + ': 无法读取文件');
    return null;
  }
  try {
    stats.json += 1;
    return JSON.parse(text);
  } catch (e) {
    err(rel + ': JSON 解析失败 - ' + e.message);
    return null;
  }
}

function exists(p) {
  return fs.existsSync(p);
}

function stripExt(file) {
  return file.replace(/\.(js|json|wxml|wxss)$/, '');
}

// ---------- 1. JSON 严格解析 ----------
const allFiles = walk(ROOT, []);
const jsonFiles = allFiles.filter(function (f) { return f.endsWith('.json'); });
const jsonCache = {};
jsonFiles.forEach(function (f) {
  jsonCache[f] = readJson(f);
});

// ---------- 2. app.json 与页面 / tabBar ----------
const appJsonPath = path.join(MP, 'app.json');
const appJson = jsonCache[appJsonPath];
if (!appJson) {
  err('miniprogram/app.json 缺失或无法解析');
} else {
  const pages = Array.isArray(appJson.pages) ? appJson.pages : [];
  if (pages.length === 0) err('miniprogram/app.json: pages 为空');
  stats.pages = pages.length;
  pages.forEach(function (p) {
    const base = path.join(MP, p);
    ['js', 'json', 'wxml', 'wxss'].forEach(function (ext) {
      if (!exists(base + '.' + ext)) {
        err('页面 ' + p + ' 缺少 ' + ext + ' 文件');
      }
    });
    if (exists(base + '.json')) {
      const pageJson = jsonCache[base + '.json'];
      if (pageJson && pageJson.navigationBarBackgroundColor && pageJson.navigationBarBackgroundColor !== '#0C100D') {
        warn(p + '.json: 导航栏背景色与设计令牌 #0C100D 不一致');
      }
    }
    if (exists(base + '.js')) {
      const js = fs.readFileSync(base + '.js', 'utf8');
      if (!/\bPage\s*\(/.test(js)) {
        warn(p + '.js: 未检测到 Page( 定义');
      }
    }
  });

  const tabBar = appJson.tabBar || {};
  const tabList = Array.isArray(tabBar.list) ? tabBar.list : [];
  if (tabBar.custom === true) {
    const tabDir = path.join(MP, 'custom-tab-bar');
    ['js', 'json', 'wxml', 'wxss'].forEach(function (ext) {
      if (!exists(path.join(tabDir, 'index.' + ext))) {
        err('custom-tab-bar 缺少 index.' + ext);
      }
    });
    const tabJson = jsonCache[path.join(tabDir, 'index.json')];
    if (!tabJson || tabJson.component !== true) {
      err('custom-tab-bar/index.json 需声明 "component": true');
    }
    if (tabList.length !== 5) {
      err('tabBar.list 应为 5 项（首页/计划/记录/统计/我的），实际 ' + tabList.length);
    }
  }
  const pageSet = pages.slice();
  tabList.forEach(function (item) {
    if (!item.pagePath) {
      err('tabBar.list 存在缺少 pagePath 的项');
      return;
    }
    if (pageSet.indexOf(item.pagePath) < 0) {
      err('tabBar.list 的 pagePath 不在 pages 中: ' + item.pagePath);
    }
    if (!item.text) err('tabBar.list 的 ' + item.pagePath + ' 缺少 text');
  });
}

// ---------- 3. usingComponents ----------
function resolveComponent(fromJson, target) {
  if (target.startsWith('/')) return path.join(MP, target.slice(1));
  return path.resolve(path.dirname(fromJson), target);
}

jsonFiles.forEach(function (file) {
  const data = jsonCache[file];
  if (!data || !data.usingComponents || typeof data.usingComponents !== 'object') return;
  Object.keys(data.usingComponents).forEach(function (alias) {
    const target = data.usingComponents[alias];
    const base = stripExt(resolveComponent(file, target));
    if (!exists(base + '.js') || !exists(base + '.json') || !exists(base + '.wxml')) {
      err(toRel(file) + ': usingComponents["' + alias + '"] 指向的组件缺失文件: ' + target);
      return;
    }
    stats.components += 1;
    if (exists(base + '.json')) {
      const compJson = jsonCache[base + '.json'] || readJson(base + '.json');
      if (compJson && compJson.component !== true) {
        err(toRel(file) + ': usingComponents["' + alias + '"] 目标 ' + toRel(base) + '.json 未声明 "component": true');
      }
    }
  });
});

// ---------- 4. WXSS @import ----------
const wxssFiles = allFiles.filter(function (f) { return f.endsWith('.wxss'); });
wxssFiles.forEach(function (file) {
  stats.wxss += 1;
  const text = fs.readFileSync(file, 'utf8');
  const re = /@import\s+["']([^"']+)["']\s*;/g;
  let m;
  while ((m = re.exec(text))) {
    const ref = m[1];
    let base = ref.startsWith('/') ? path.join(MP, ref.slice(1)) : path.resolve(path.dirname(file), ref);
    if (!exists(base) && !exists(base + '.wxss')) {
      err(toRel(file) + ': @import 路径不存在 - ' + ref);
    }
  }
});

// ---------- 5. WXML 检查 ----------
function findHandler(jsText, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp('(^|[^\\w$])' + esc + '\\s*:\\s*(?:async\\s+)?function\\b');
  const re2 = new RegExp('(^|[^\\w$])' + esc + '\\s*\\(', 'm');
  return re1.test(jsText) || re2.test(jsText);
}

function scanWxml(file) {
  const rel = toRel(file);
  stats.wxml += 1;
  const content = fs.readFileSync(file, 'utf8');
  if (/\?\.|\?\?/.test(content)) {
    err(rel + ': 使用了 WXML 不支持的 ?. 或 ?? 运算符');
  }
  const handlers = [];
  const stack = [];
  let i = 0;
  const n = content.length;
  while (i < n) {
    const lt = content.indexOf('<', i);
    if (lt < 0) break;
    if (content.startsWith('<!--', lt)) {
      const end = content.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    let j = lt + 1;
    let quote = '';
    while (j < n) {
      const ch = content[j];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j += 1;
    }
    if (j >= n) {
      err(rel + ': 存在未结束的标签（位置偏移 ' + lt + '）');
      break;
    }
    const raw = content.slice(lt + 1, j).trim();
    if (raw.startsWith('/')) {
      const name = raw.slice(1).trim().split(/\s+/)[0];
      const top = stack.pop();
      if (!top) {
        err(rel + ': 多余的闭合标签 </' + name + '>');
      } else if (top.name !== name) {
        err(rel + ': 闭合标签 </' + name + '> 与 <' + top.name + '> 不匹配');
      }
    } else if (raw) {
      const nameMatch = /^([a-zA-Z][\w-]*)/.exec(raw);
      if (nameMatch) {
        const name = nameMatch[1];
        const selfClose = /\/\s*$/.test(raw);
        if (!selfClose && VOID_TAGS.indexOf(name) < 0) {
          stack.push({ name: name, pos: lt });
        }
        if (/\bwx:for\s*=/.test(raw) && !/\bwx:key\s*=/.test(raw)) {
          warn(rel + ': <' + name + '> 使用 wx:for 但缺少 wx:key');
        }
        const evRe = /\b(?:bind|catch):?([a-zA-Z][\w-]*)\s*=\s*"([^"]+)"/g;
        let em;
        while ((em = evRe.exec(raw))) {
          handlers.push({ event: em[1], handler: em[2].trim(), tag: name });
        }
      }
    }
    i = j + 1;
  }
  if (stack.length > 0) {
    err(rel + ': 存在未闭合标签 <' + stack.map(function (s) { return s.name; }).join('>, <') + '>');
  }

  const jsFile = file.replace(/\.wxml$/, '.js');
  if (exists(jsFile)) {
    const jsText = fs.readFileSync(jsFile, 'utf8');
    handlers.forEach(function (h) {
      if (!findHandler(jsText, h.handler)) {
        err(rel + ': <' + h.tag + '> 绑定的处理函数 ' + h.handler + ' 在 ' + toRel(jsFile) + ' 中未找到');
      }
    });
  }
}

const wxmlFiles = allFiles.filter(function (f) { return f.endsWith('.wxml'); });
wxmlFiles.forEach(scanWxml);

// ---------- 6. JS 语法检查 ----------
const jsFiles = allFiles.filter(function (f) { return f.endsWith('.js'); });
jsFiles.forEach(function (file) {
  stats.js += 1;
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.status !== 0) {
    const msg = (res.stderr || res.stdout || '').split('\n').filter(Boolean).slice(0, 3).join(' | ');
    err(toRel(file) + ': JS 语法检查失败 - ' + msg);
  }
});

// ---------- 7. 云函数与数据库配置 ----------
const fnIndex = path.join(FUNCTIONS, 'workoutService', 'index.js');
const fnService = path.join(FUNCTIONS, 'workoutService', 'service.js');
const fnPkg = path.join(FUNCTIONS, 'workoutService', 'package.json');
[fnIndex, fnService, fnPkg].forEach(function (f) {
  if (!exists(f)) err('云函数文件缺失: ' + toRel(f));
});
if (exists(fnPkg)) {
  const pkg = jsonCache[fnPkg];
  if (pkg && (!pkg.dependencies || !pkg.dependencies['wx-server-sdk'])) {
    err('cloudfunctions/workoutService/package.json 缺少 wx-server-sdk 依赖');
  }
}
if (exists(fnIndex)) {
  const idx = fs.readFileSync(fnIndex, 'utf8');
  if (!/getWXContext\s*\(/.test(idx)) {
    err('cloudfunctions/workoutService/index.js: 未从 cloud.getWXContext() 取微信身份');
  }
}
if (exists(fnService)) {
  const svc = fs.readFileSync(fnService, 'utf8');
  if (/payload\.(owner|openid|OPENID|_openid)/.test(svc)) {
    err('cloudfunctions/workoutService/service.js: 疑似信任客户端传入的身份字段');
  }
}

const dbConfigPath = path.join(ROOT, 'database', 'collections.json');
if (!exists(dbConfigPath)) {
  err('缺少数据库权限配置 database/collections.json');
} else {
  const dbConfig = jsonCache[dbConfigPath];
  if (dbConfig) {
    const cols = Array.isArray(dbConfig.collections) ? dbConfig.collections : [];
    const names = cols.map(function (c) { return c.name; });
    ['users', 'workouts'].forEach(function (need) {
      if (names.indexOf(need) < 0) err('database/collections.json 缺少集合配置: ' + need);
    });
    cols.forEach(function (c) {
      if (!c.securityRule || typeof c.securityRule.read === 'undefined' || typeof c.securityRule.write === 'undefined') {
        err('database/collections.json: 集合 ' + c.name + ' 缺少 securityRule');
      }
    });
  }
}

// ---------- 8. 工程配置与交付文件 ----------
const projPath = path.join(ROOT, 'project.config.json');
if (!exists(projPath)) {
  err('缺少 project.config.json');
} else {
  const proj = jsonCache[projPath];
  if (proj) {
    if (proj.miniprogramRoot !== 'miniprogram/') err('project.config.json: miniprogramRoot 应为 miniprogram/');
    if (proj.cloudfunctionRoot !== 'cloudfunctions/') err('project.config.json: cloudfunctionRoot 应为 cloudfunctions/');
    if (!proj.appid) err('project.config.json: 缺少 appid（可先用测试号占位）');
  }
}

const gitignorePath = path.join(ROOT, '.gitignore');
if (!exists(gitignorePath)) {
  err('缺少 .gitignore');
} else {
  const gi = fs.readFileSync(gitignorePath, 'utf8');
  ['project.private.config.json', 'node_modules/'].forEach(function (need) {
    if (gi.indexOf(need) < 0) err('.gitignore 未忽略 ' + need);
  });
}

if (!exists(path.join(ROOT, 'docs', 'setup.md'))) {
  err('缺少 docs/setup.md');
}
if (!exists(path.join(ROOT, 'docs', 'testing.md'))) {
  warn('缺少 docs/testing.md（测试记录）');
}

// ---------- 9. 敏感信息扫描 ----------
const SECRET_PATTERNS = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, msg: '疑似私钥' },
  { re: /\bAKID[0-9A-Za-z]{16,}\b/, msg: '疑似腾讯云 SecretId' },
  { re: /"secret(?:Key|Id)"\s*:\s*"[^"]{8,}"/i, msg: '疑似云密钥配置' },
  { re: /"privateKey"\s*:\s*"[^"]{8,}"/i, msg: '疑似私钥配置' }
];
const textExts = ['.js', '.json', '.md', '.wxml', '.wxss', '.html'];
allFiles.forEach(function (file) {
  if (textExts.indexOf(path.extname(file)) < 0) return;
  if (toRel(file).startsWith('design/')) return;
  const text = fs.readFileSync(file, 'utf8');
  SECRET_PATTERNS.forEach(function (p) {
    if (p.re.test(text)) err(toRel(file) + ': ' + p.msg + '，请勿提交密钥或私密配置');
  });
});

const configPath = path.join(MP, 'utils', 'config.js');
if (exists(configPath)) {
  const cfg = fs.readFileSync(configPath, 'utf8');
  if (/cloudEnvId\s*:\s*['"][^'"]+['"]/.test(cfg)) {
    warn('miniprogram/utils/config.js: cloudEnvId 已填写具体值，请确认不是私密环境配置（留空则使用开发者工具当前环境）');
  }
}
if (exists(path.join(ROOT, 'project.private.config.json'))) {
  warn('根目录存在 project.private.config.json（已被 .gitignore 忽略，请勿提交）');
}

// ---------- 输出 ----------
console.log('静态检查统计: ' + JSON.stringify(stats));
if (warnings.length) {
  console.log('\n警告 (' + warnings.length + '):');
  warnings.forEach(function (w) { console.log('  - ' + w); });
}
if (errors.length) {
  console.error('\n错误 (' + errors.length + '):');
  errors.forEach(function (e) { console.error('  - ' + e); });
  process.exit(1);
}
console.log('\n静态检查通过：0 错误，' + warnings.length + ' 警告。');
