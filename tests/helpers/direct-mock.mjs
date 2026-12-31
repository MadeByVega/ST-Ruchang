// 测试夹具专用：把只提供 generateRaw 的旧 mock context 桥接到本地参数构造直发接口。
// 生产代码只调用 context.ChatCompletionService.sendRequest 发送，不回落 generateRaw；每次发送动态读取当前 out.generateRaw 以支持测试中途替换。
export function makeMockOpenAI(defaultSource = 'openai') {
    return {
        getChatCompletionModel: () => 'mock-model',
        createGenerationParameters: (settings, model, type, messages) => ({
            chat_completion_source: settings?.chat_completion_source || defaultSource,
            model: model || settings?.model || 'mock-model',
            messages,
            stream: true,
        }),
    };
}

export function withDirectMock(ctx, opts = {}) {
    if (!ctx || typeof ctx !== 'object') return ctx;
    if (typeof ctx.ChatCompletionService?.sendRequest === 'function' && ctx.openai?.createGenerationParameters) return ctx;
    const out = { ...ctx };
    const defaultSource = opts.source || ctx.chatCompletionSettings?.chat_completion_source || 'openai';
    if (!out.mainApi) out.mainApi = opts.mainApi || 'openai';
    out.chatCompletionSettings = { chat_completion_source: defaultSource, ...(ctx.chatCompletionSettings || {}) };
    if (out.chatCompletionSettings.chat_completion_source === 'deepseek' && out.chatCompletionSettings.reverse_proxy === undefined) out.chatCompletionSettings.reverse_proxy = '';
    if (out.chatCompletionSettings.chat_completion_source === 'custom') {
        if (out.chatCompletionSettings.custom_url === undefined) out.chatCompletionSettings.custom_url = 'https://mock.local/v1';
        if (out.chatCompletionSettings.custom_include_body === undefined) out.chatCompletionSettings.custom_include_body = '';
        if (out.chatCompletionSettings.custom_exclude_body === undefined) out.chatCompletionSettings.custom_exclude_body = '';
    }
    if (!out.getChatCompletionModel) out.getChatCompletionModel = () => 'mock-model';
    if (!out.openai?.createGenerationParameters) out.openai = makeMockOpenAI(defaultSource);
    if (typeof out.ChatCompletionService?.sendRequest !== 'function') {
        out.ChatCompletionService = {
            sendRequest: async (body, stream, signal) => {
                const fn = out.generateRaw;
                if (typeof fn !== 'function') throw new Error('mock generateRaw not configured');
                const prompt = Array.isArray(body?.messages) ? body.messages.map(m => m?.content ?? '').join('\n') : String(body?.prompt || '');
                return fn.call(out, { prompt, responseLength: body?.max_tokens, max_tokens: body?.max_tokens, signal, stream: false });
            },
        };
    }
    return out;
}
