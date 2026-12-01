# Keybloom 桌宠联动（HanaAgent 插件）

让 Keybloom 的桌宠跟着 HanaAgent 干活：开始处理时进入工作状态，读文件时看资料，改文件时敲键盘，跑命令时用藤蔓按回车，出错和完成时都有反应。

## 安装

1. **Keybloom**：设置菜单 → 「AI 与 MCP 扩展」打开（默认端口 27420）。
2. **HanaAgent**：设置 → 插件，打开「允许完全权限插件」（Allow full-access plugins）。
3. 把 `hana-keybloom` 文件夹（或 `hana-keybloom.zip`）拖进插件页面的安装区域，打开它的开关。
4. 正在进行中的对话会在下一次空闲时生效，新开的对话立即生效。

## 它做了什么

只监听 HanaAgent 自己的四个事件，转发给本机的 Keybloom（`http://127.0.0.1:27420/hook?source=Hana`）：

| HanaAgent 事件 | 桌宠反应 |
|---|---|
| `agent_start`（收到消息开始干活） | 进入工作状态 |
| `tool_call`（调用工具） | 按工具类型：bash 跑命令 / edit、write 写代码 / read、grep 看资料 … |
| `tool_result` 且出错 | 出错反应 |
| `agent_end`（回复完成） | 完成反应 |

- 只连本机 127.0.0.1，不联网，不读写任何文件。
- 不会修改或拦截工具调用。
- Keybloom 没开时请求会静默失败，HanaAgent 不受影响。
- 需要「完全权限」只是因为 HanaAgent 的事件监听（extensions）只开放给完全权限插件。

## 改端口

如果在 Keybloom 里改过端口：设置环境变量 `KEYBLOOM_PORT`，或者改 `extensions/keybloom.js` 里的 `DEFAULT_PORT`。
