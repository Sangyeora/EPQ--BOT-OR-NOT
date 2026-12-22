# AUTHOR UNKNOWN 研究管理

**默认只供演示。** 普通游戏用 `/`，无剧情的参与者入口用 `/?study=1`，管理入口用 `/admin`。研究入口首次打开显示练习内容，实际状态以该页标记和 `/api/study` 为准。不要把示例语料或测试记录作为 EPQ 样本。

## 本机启动

在项目目录打开 Bash，运行以下命令。在提示时输入独立的高强度管理员密码。密码只传给本次启动的进程，控制台不回显。

```bash
read -r -s -p 'Admin password: ' ADMIN_SECRET
printf '\n'
AUTHOR_ADMIN_PASSWORD="$ADMIN_SECRET" python3 app.py --host 127.0.0.1 --port 3010
unset ADMIN_SECRET
```

浏览器访问 `http://127.0.0.1:3010/admin`，用户名为 `admin`。未设置 `AUTHOR_ADMIN_PASSWORD` 时，管理页、脚本、语料和所有导出均返回 404。登录采用 HTTP Basic，浏览器可能缓存凭据，管理操作建议使用单独的私密窗口并在完成后关闭。不要把密码放进仓库、网页或 URL。

## 从草稿到实验

1. 在 **Corpus** 逐条添加英文材料，或导入 UTF-8 CSV、JSON 对象数组。请求体上限为 4 MB。必填字段为 `id`、`pair`、`label`、`text`。每个配对须同时包含一篇 `Human` 和一篇 `AI`。配对编号可表示共同主题。可记录出处 `provenance`、许可 `permissions`、生成设置 `generation` 和公开引用 `citation`。最后一项是包含 `title` 和 HTTPS `url` 的 JSON 对象，CSV 中以 JSON 字符串写入。
2. 导入只新增记录，重复 ID 会取消整批导入。修改已有材料请点选记录并保存新修订。对于以公式符号开头的内容，CSV 导出会加单引号保护。需要精确还原原文时使用 JSON。
3. 在 **Deployment** 选择 Pilot，填写每人阅读的偶数篇数，默认 10。填写经确认的参与说明，涵盖目的、程序、数据用途、保存期、退出方式及联系方式。选足完整配对，检查后应用。系统按参与者随机抽取所需配对，再打乱顺序。后续修改不会改变已开始的会话。选择 Study demo only 可停止新报名。
4. 正式研究仅在获得学校和项目所需许可、确认材料和说明后启用。重新启动服务时在同一命令设置 `AUTHOR_RESEARCH_APPROVED=1`，再到 Deployment 选择 Formal study。人类文本需填写许可及出处或引用，AI 文本需填写生成设置。开关不会验证实际许可、材料质量或匹配程度。各条件均需单独进行预试和检查。
5. 使用独立浏览器窗口检查参与流程。游戏内虚构协议不能替代研究同意。参与者在同一浏览器可以暂停、恢复、撤回。预实验和正式研究每题只能选 AI 或 Human，并需标注具体词句或明确表示没有具体线索。实验材料始终保留英文，结束前不返回真实标签。

## 核查及导出

- **Responses** 按数据集和发布版本筛选。Formal study、Pilot、Study demo、Immersive gameplay 互相独立。前两类仅统计和导出完成的会话。撤回的会话从后续查询和导出中排除。沉浸模式默认只统计前 10 题，另选 Optional 查看追加题。通过 API 直接导出全部游戏记录时用 `block` 字段区分 `core` 与 `optional`。
- 选择匿名会话可查看每题的原始文本和标记。Raw JSON 和 Raw CSV 包含标签、判决、正确性、顺序、文档和修订号、用时，以及从 0 开始的词序 `evidence`。连续词的 `phrases` 起止位置都包含在内，保留中间标点。响应时间单位为毫秒，`client_active` 为客户端活动时间，`server_elapsed` 为缺少前者时的服务端间隔，二者应分开分析。
- 以 AI 为阳性。Human → AI 是假阳性，AI → Human 是假阴性。不确定不计入准确率分母。Token CSV 按实际来源和不区分大小写的词形统计。每次出现计一次曝光，选择率为被标记次数除以曝光次数。一个人看到两次同一词，分母就增加二。
- 在项目根目录运行 `python3 -m unittest discover -s tests -v`。测试使用独立临时数据库和测试材料。

## 部署与隐私边界

SQLite 文件默认为 `instance/author-unknown.sqlite3`，可用 `AUTHOR_DATABASE` 指定持久化路径。使用 SQLite 的备份工具或停服后进行受控备份，切勿公开数据库、备份及导出文件。会话靠两枚独立的 HttpOnly Cookie 恢复，最长 30 天。清除 Cookie 可能丢失恢复与自助撤回入口，不能防止同一人在其他设备重新参与。撤回不自动销毁本地记录或已导出副本，需要按获批的保存与删除流程处理。

自带 Python 服务适合本机和受控测试。联网招募前应使用 HTTPS、反向代理访问控制和登录限速，设置 `AUTHOR_SECURE_COOKIE=1`，限制管理路径可访问范围，核实服务器及代理日志策略。当前仅有一个管理员账号，没有多因素验证或自动删除计划。未开展真实招募、伦理审查或统计效力验证。
