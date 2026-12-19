# 本地测试

- Windows 下从项目目录运行 `node scripts/test.mjs`，有 npm 时也可运行 `npm test`。筛选示例：`node scripts/test.mjs --test-name-pattern=关键词`。
- 测试内存保护失败时停止，不绕过；不要直接运行 `node --test`，不要同时启动多个测试。测试前置模块只是防误操作提示，不能作为安全边界。
