// This catches accidental direct runs; an environment variable is not a security boundary.
if (process.platform === 'win32' && !/^Local\\RuchangTest-[0-9a-f]{32}$/.test(process.env.RUCHANG_TEST_JOB_NAME ?? '')) {
  throw new Error('Windows 测试请在项目目录运行 node scripts/test.mjs；不要直接运行 node --test。');
}
