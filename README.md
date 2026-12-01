# 拾题 · Quiz Studio

原生 HTML、CSS 和 JavaScript 实现的共享词汇池刷题站。Cloudflare Workers 提供 API 和受保护的管理页面，Workers Static Assets 提供前台文件，D1 保存发布内容、账户和学习记录。游客可直接进入首页。默认题库含 122 道原题，五章各有独立选项池。

正式站使用已有域名下的拾题子域名。[打开拾题](https://shiti.apexdaishi.xyz/)

## 本地启动

安装 Node.js 24 LTS 和 npm。在项目目录执行以下命令。

```sh
npm ci
npm run db:local
npm run dev
```

浏览器打开终端显示的本机地址，通常为 `http://localhost:8787`。保留 `.cloudflare/state/` 即可在停止服务后继续使用同一份本地 D1。迁移由 CLI 的 `d1_migrations` 表跟踪，多次运行只应用新的迁移。运行 `npm run build` 可本地验证并生成 Cloudflare Build Output。直接双击 HTML 无法连接题库 API。

## 游客、学习账户和管理员

- 首页提供顺序、随机、模拟测试模式。每轮保存题序、位置和选择。已答数决定进度，练习正确率以已作答题数为分母。模拟测试通过末题的「交卷」统一评分，未答计零分。随时可以从答题卡跳到末题。模拟测试用于自测，同一公开题库的练习模式也提供答案。
- 顶部导航可进入当前题库的错题或收藏练习。答错自动收录，错题重练答对后从下次错题练习移出。当前轮保留原顺序。重新开始会建立新一轮。小屏从底部「答题卡」打开进度和重练操作。
- 游客的学习数据保存在当前浏览器、当前站点来源的 LocalStorage。相同来源下的旧版 `shiti-v2` 教材存档会转换为新格式。文件地址、localhost、线上域名各自使用独立存储。
- 学习账户可从「登录 → 注册学习账号」创建。注册和登录时可勾选合并本机游客记录。账户默认使用独立空间。选项、位置、错题和收藏先保存本地，再合并写入 D1。离线待发记录会在恢复网络或下次打开时重试。另一设备登录或返回前台会拉取记录，账户对话框也可手动同步。对同一条记录的冲突按修改时间和设备标识裁决。
- 管理员登录后可从账户对话框进入后台，也可打开 `/admin`。管理员页面和管理脚本由 Worker 在验证会话后返回。后台每次保存写入草稿，点击「发布草稿」后前台才会看到新版本。学生无需重新登录。活动中的页面切换回来或刷新即检查出版版本。

## 初始化首个管理员

准备一段至少 32 字节的随机密钥，用密码管理器保存。部署包不含管理员密码或初始化密钥。

1. 本地开发时在项目根目录新建 `.dev.vars`，写入 `ADMIN_SETUP_KEY=你生成的随机密钥`，重启开发服务。生产环境请在 Cloudflare 控制台打开对应 Worker，进入 Settings → Variables and Secrets，新增同名 **Secret**。
2. 在操作人员电脑运行 `python3 scripts/admin-init.py http://localhost:8787`。生产时替换为实际的 HTTPS 站点根地址。Windows 可使用 `py`。脚本逐项提示输入新管理员账号、初始化密钥和新密码，敏感输入不回显。Python 仅为该一次性运维工具所用。
3. 打开首页登录，确认可以进入后台，然后从本地配置或 Cloudflare Secrets 中移除初始化密钥。数据库约束使首次初始化具有排他性。普通注册只能建立学生账户。

## 部署到 Cloudflare

项目固定了 Cloudflare CLI `cf`、Wrangler 构建器和依赖版本。仅使用 Worker、静态资源和 D1，无需个人电脑在发布后保持开机。下面的命令会操作你选定的 Cloudflare 账户，应在确认正式部署时执行。

1. 开通 Workers 和 D1，在 Workers & Pages 确认 workers.dev 子域。使用已有免费套餐即可开始。实际额度消耗与流量、存储和写入量有关。
2. 在项目目录执行登录和建库命令。已有目标库时可使用该库的 ID；首次部署建议使用空库。也可在控制台的 Storage & databases → D1 创建数据库并复制 UUID。

```sh
npx cf auth login
npx cf d1 create --name shiti-db
```

3. 在当前终端设置目标 D1 的 UUID。下列为 macOS / Linux 命令。PowerShell 使用 `$env:SHITI_D1_ID="实际 UUID"`。

```sh
export SHITI_D1_ID="实际 UUID"
npx cf d1 migrations apply "$SHITI_D1_ID" --dir migrations
npm run deploy
```

`npm run deploy` 使用 production 模式，将 `DB` 绑定到上面的 UUID，将 `public/` 作为静态资源上传。管理源码、教材源文件、数据库、密钥文件均在静态目录之外。控制台应能看到 Worker 的 D1 绑定名 `DB`。若使用 CI，设置同名环境变量和权限受限的 Cloudflare API token。生产配置同时绑定 `shiti.apexdaishi.xyz`。更新部署时使用已有的 `shiti-db` 数据库 ID。

4. 在 HTTPS 站点确认首页显示五章和 122 题，再完成上节的管理员初始化。用普通浏览器窗口做题并刷新，用另一窗口登录同一学习账号检查同步。上传模板为草稿，发布后查看前台，再发布一次 Worker 并复查数据。这是生产环境的验收步骤。

## 导入与编辑

管理页支持新建、重命名、撤下发布、归档与恢复题库，增删改章节及词汇池、题目增删改、按题干或答案搜索、分页勾选批量删除。单题删除可勾选一行后点击「删除所选」。章节名、词汇池和题目都必须通过服务端校验。一次保存采用版本校验和 D1 事务，旧窗口保存会收到冲突提示；重新载入当前草稿后再修改。

| 格式 | 输入约定 |
| --- | --- |
| HTML | 从原始格式的 `const RAW_DATA = {...};` 提取对象、数组、数字和字符串。使用 Acorn 解析语法树，只读取允许的字面量。其他脚本不参与执行。 |
| JSON | 参考 `public/templates/bank.json`。根对象含 `name, chapters`。章节含 `id, name, options, questions`。题目含 `id, type, number, section, sentence, answer, translation, explanation`，当前类型为 `pool-fill`。完整后台导出可直接导回。兼容旧版单章对象和章数组 JSON。 |
| CSV | 使用 UTF-8，允许 BOM、引号、逗号及多行字段。必须有 chapter、number、sentence、answer、options 列，另支持 section、translation、explanation。 |
| XLSX | 首张工作表使用与 CSV 相同的表头。原题号若含前导零，单元格请设为文本。 |

表格中，同章第一行的 `options` 填 JSON 字符串数组（例如 `["solid","liquid","gas"]`），后续行可留空或重复相同数组。模板在后台可下载。题干用 `___` 表示填空，答案须逐字匹配池中一项。允许多个题目共用同一答案。导入先显示章节、数量和样题，确认后写入草稿。追加时同名章节合并词汇池并检查章内重复题干，任何非法记录会阻止整个批次。按新题库导入可建立独立副本。

源文件上限 6 MiB，API 请求上限 8 MiB，每库 10000 题、最多 500 章，每章最多 2000 个选项。目录题量在保存草稿时统计。浏览器按选中题库读取内容，在页面内缓存最近两个题库，按发布版本失效。作答不会触发题库下载。答题卡每组最多 100 题，后台表格每页 40 行。后台修改保存完整草稿，大库频繁修改会消耗更多 D1 行写入额度。

## 原题迁移与维护

`source/original.html` 是教材来源。运行 `npm run seed:generate` 重新生成 `migrations/0002_original.sql`。可用 `node scripts/seed.mjs 路径.html` 指定相同格式的来源。原号在 Text A、B 间允许重复，稳定 ID 同时包含章和分类。教材疑点见 `docs/教材核对.md`。生产已应用的 migration 应保留原文，后续教材修订通过后台或新的 migration 发布。

| 目录 | 用途 |
| --- | --- |
| public/ | 前台、共用样式、练习状态、学习数据同步和三种标准模板 |
| src/ | Worker 路由、鉴权、D1 存取、数据校验、导入解析及私有管理页面 |
| scripts/ | 教材迁移、私有管理脚本打包、管理员初始化 |
| migrations/ | 关系表、外键、索引、版本约束及 122 题种子 |
| tests/、docs/ | 自动化验收、实际截图、开发计划、教材核对和测试报告 |

`question_banks` 保存草稿与发布版本指针。`editions`、`chapters`、`questions` 保存版本化题库。共享选项以有序数组按章保存，题目在各版本保留逻辑 ID。`learning` 按用户和记录键保存导航、练习轮次、逐题作答、错题与收藏，适应稳定题号跨版本引用。`users`、`sessions`、`attempts` 管理账户、会话、限流。会话令牌只在 Cookie 中交给浏览器，D1 存摘要。密码使用随机盐和 PBKDF2-SHA256，服务端检查来源、角色和账户归属。

## 备份与恢复

**题库备份。** 管理页选择题库，点击「导出 JSON」。导出的是当前草稿，含稳定题号和完整词汇池。按新题库导入、核对、发布可恢复内容；新库具有新的题库 ID。保留原题库身份、用户和学习记录时使用完整 D1 备份。

**完整数据库。** 记录生产 D1 UUID 和 Worker 配置。Cloudflare D1 支持 SQL 导出与 Time Travel。对于 SQL 备份，可用随项目安装的 Wrangler；下列命令的数据库参数使用控制台中的数据库名称。在已经授权 Wrangler 的终端运行（首次可执行 `npx wrangler login`）。

```sh
npx wrangler d1 export shiti-db --config scripts/backup.wrangler.json --remote --output ./shiti-backup.sql
```

把备份放在受访问控制且加密的存储中，SQL 包含用户密码哈希、会话摘要和学习记录。恢复演练先创建独立空库，例如 `shiti-restore`，导入完整快照，再核对版本、外键和题数。

```sh
npx wrangler d1 execute shiti-restore --config scripts/backup.wrangler.json --remote --file ./shiti-backup.sql
npx wrangler d1 execute shiti-restore --config scripts/backup.wrangler.json --remote --command "PRAGMA foreign_key_check"
npx wrangler d1 execute shiti-restore --config scripts/backup.wrangler.json --remote --command "SELECT id,draft,published FROM question_banks"
```

快照已包含当时的迁移记录和题库数据，无需再次手工执行种子 SQL。验证新库后，按发布流程将 `SHITI_D1_ID` 切到恢复库，重新部署绑定。原库继续保留到验收完成。也可以在 D1 的 Time Travel 中选择可用时间点恢复，原位恢复前应先导出当前状态并确认覆盖范围。Cloudflare Secrets 需独立保管。游客存档仅在浏览器，同源浏览器数据被清除后无法从 D1 恢复。

## 测试

```sh
npm test
npx playwright install --with-deps chromium webkit
npm run test:browser
```

浏览器测试会准备临时目录和独立本地 D1，创建随机测试凭证，执行网页交互并更新截图。默认使用 45193 端口，可设 `TEST_PORT`。测试运行后清理临时实例。最新结果与限制见 `docs/测试报告.md`。

## 官方参考

- [Cloudflare CLI 配置与构建](https://developers.cloudflare.com/cf/projects/cloudflare-config/)
- [Workers Static Assets 路由](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)
- [D1 Workers Binding 与批处理](https://developers.cloudflare.com/d1/worker-api/d1-database/)
- [D1 数据导入与导出](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
- [D1 免费套餐额度](https://developers.cloudflare.com/d1/platform/pricing/)

## 轮次、归档与修订

- 顶部“记录”可重新打开本机或当前账户中的历史轮次。普通练习的游客合并会补入尚未作答的题，冲突作答可打开原轮次查看。新轮次固定本轮选项排列，每次选择按答案值保存。
- 新模拟卷保存当版题面、词汇池、题序、逐题判定、未答数、总分和交卷时间。刷新、重新登录或题库改版后仍可回看。缺少可靠快照的老卷会标明“旧版成绩无法完整复原”。
- 同步按账户和递增游标分页，写入冲突采用服务端确认值。离线退出保留原账号的待传队列。看到“服务端撤销未确认”时，在该设备恢复网络以完成撤销。存储写满时可用提示旁的“导出记录”保留内存中的更改。
- 管理后台的“撤下发布”只清空发布指针。“归档题库”保留指针和内容，“恢复题库”恢复原可见性。只有归档题库提供永久删除，须输入完整题库 ID 再确认。D1 的 admin_events 记录操作账号、目标、动作、结果与时间。
- 四种格式都可导入草稿。草稿导出为 JSON 后可按原章节及题目 ID 导回。空章可以保存，发布前必须补齐题目。切库会关闭编辑框并使预览失效，草稿冲突后需要重新检查。
- 管理员忘记密码时，由有目标 D1 编辑权限的运维人员在受信任终端运行以下命令。脚本只轮换匹配管理员的密码并撤销该账号会话。Cloudflare 控制台可移除或替换 ADMIN_SETUP_KEY；已初始化的库有唯一管理员约束。

```sh
python3 scripts/admin-recover.py <正式库UUID>
```

生产内容和 Worker 可以分别回退。先在 D1 核对目标库 ID、当前发布版本、目标版本的 released 标记和题量。以下示例只适用于 medical 已发布 v2 且需要切回曾发布的 v1。检查返回恰好一行；草稿、用户和学习记录保留。

```sql
UPDATE question_banks SET published=1,updated_at=unixepoch()
WHERE id='medical' AND published=2 AND archived=0
  AND EXISTS(SELECT 1 FROM editions WHERE bank='medical' AND rev=1 AND released=1)
RETURNING id,draft,published;
```

医学英语变更清单与待核教材术语见[第 2 版审校单](docs/医学英语修订.md)。
