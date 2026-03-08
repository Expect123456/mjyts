// Node.js Express后端服务，用于调用豆包文生图API
const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const port = 3000;

// 配置Access Key和Secret Key（使用用户提供的API Key）
// 注意：豆包文生图API使用API Key作为Authorization头
const API_KEY = 'c307a7ea-75fb-4fba-a17c-2d6e8779bacc';

// 可配置项：AUTH_MODE 可选值 'bearer'|'apikey'|'x-api-key'|'none'，默认 'apikey'
const AUTH_MODE = process.env.AUTH_MODE || 'apikey';
// 模型 ID（必选），可通过环境变量覆盖。默认使用你示例中的 4.5 模型
const MODEL_ID = process.env.MODEL_ID || 'doubao-seedream-4-5-251128';
// 开发模拟模式：若设为 'true' 则直接返回模拟图片 URL（避免调用第三方鉴权）
const DEV_MOCK = process.env.DEV_MOCK === 'true';
// 可选的模拟图片地址（优先使用项目内现有图片）
const MOCK_IMAGE_URL = process.env.MOCK_IMAGE_URL || `http://localhost:${port}/images/波浪纹.jpg`;

// 处理跨域问题 - 允许前端访问
app.use(cors({
    origin: '*', // 允许所有来源访问，确保前端可以调用
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// 解析JSON请求体
app.use(express.json());

// 静态资源 - 暴露 images 目录（用于 DEV_MOCK 下返回的本地图片）
app.use('/images', express.static(path.join(__dirname, 'images')));

// 处理生成图片的请求
app.post('/generate-image', async (req, res) => {
    try {
        // 1. 获取前端传来的纹样组合参数
        const { patterns } = req.body;

        // 记录请求头与请求体，便于排查前端请求问题（同时写入 debug 日志）
        console.log('\n--- 收到前端请求 /generate-image ---');
        console.log('客户端 IP:', req.ip || req.connection.remoteAddress);
        console.log('请求头:', JSON.stringify(req.headers, null, 2));
        console.log('请求体:', JSON.stringify(req.body, null, 2));
        try {
            fs.appendFileSync('debug.log', `\n--- ${new Date().toISOString()} 收到前端请求 ---\n`);
            fs.appendFileSync('debug.log', `IP: ${req.ip || req.connection.remoteAddress}\n`);
            fs.appendFileSync('debug.log', `Headers: ${JSON.stringify(req.headers)}\n`);
            fs.appendFileSync('debug.log', `Body: ${JSON.stringify(req.body)}\n`);
        } catch (e) {
            console.error('写 debug.log 失败:', e.message);
        }
        
        // 验证参数
        if (!patterns || !Array.isArray(patterns) || patterns.length < 2) {
            return res.status(400).json({
                success: false,
                error: '请选择至少两个纹样'
            });
        }
        
        // 2. 构建生成图片的prompt
        const patternNames = patterns.join('、');
        const prompt = `生成一张包含${patternNames}的马家窑风格纹样图片，色彩丰富，构图精美，具有传统艺术美感，适合用作陶瓷装饰。`;
        
        console.log('\n=== 生成图片请求 ===');
        console.log('纹样组合:', patternNames);
        console.log('生成提示:', prompt);
        
        // 3. 调用豆包文生图API（使用你提供的生成接口）
        const apiUrl = process.env.API_URL || 'https://ark.cn-beijing.volces.com/api/v3/images/generations';
        
        console.log('调用API地址:', apiUrl);
        console.log('AUTH_MODE:', AUTH_MODE, 'DEV_MOCK:', DEV_MOCK);

        // 如果启用了开发模拟模式，跳过远端调用，直接返回模拟图片
        if (DEV_MOCK) {
            console.log('⚠️ DEV_MOCK 已启用，返回模拟图片:', MOCK_IMAGE_URL);
            return res.json({
                success: true,
                imageUrl: MOCK_IMAGE_URL,
                patterns: patterns,
                prompt: prompt,
                timestamp: new Date().toISOString()
            });
        }

        // 使用用户指定的认证头（固定为 Bearer <API_KEY>，依据你的要求替换）
        const headers = {
            'Authorization': `Bearer ${API_KEY}`,
            'Content-Type': 'application/json'
        };

        console.log('使用请求头:', JSON.stringify(headers));

        // 构建远端请求体，遵循你提供的 curl 示例
        const payload = {
            model: req.body.model || MODEL_ID,
            prompt: prompt,
            sequential_image_generation: req.body.sequential_image_generation || 'disabled',
            response_format: req.body.response_format || 'url',
            size: req.body.size || '2K',
            stream: req.body.stream === undefined ? false : req.body.stream,
            watermark: req.body.watermark === undefined ? true : req.body.watermark
        };

        // 如果前端传入了 image 字段（URL 或 base64），传递给远端（部分模型支持）
        if (req.body.image) payload.image = req.body.image;

        console.log('\n-- 远端请求负载(payload) --');
        console.log(JSON.stringify(payload, null, 2));
        try { fs.appendFileSync('debug.log', `\nPayload: ${JSON.stringify(payload)}\n`); } catch(e){}

        // 调用远端接口并捕获更详细的错误信息
        let response;
        try {
            response = await axios.post(apiUrl, payload, {
                headers: headers,
                timeout: 30000 // 30秒超时
            });
        } catch (axiosError) {
            console.error('\n✖ 调用远端 API 出错 (axios)');
            // 有响应但状态非2xx
            if (axiosError.response) {
                console.error('远端状态:', axiosError.response.status);
                console.error('远端响应头:', JSON.stringify(axiosError.response.headers, null, 2));
                console.error('远端响应体:', JSON.stringify(axiosError.response.data, null, 2));
                try { fs.appendFileSync('debug.log', `\nRemote Error Status: ${axiosError.response.status}\nRemote Data: ${JSON.stringify(axiosError.response.data)}\n`); } catch(e){}

                return res.status(axiosError.response.status).json({
                    success: false,
                    stage: 'remote_response_error',
                    error: axiosError.message,
                    remoteStatus: axiosError.response.status,
                    remoteData: axiosError.response.data
                });
            }

            // 请求已发出但没有收到响应
            if (axiosError.request) {
                console.error('请求已发送但未收到响应，axiosError.request:', axiosError.request);
                return res.status(502).json({
                    success: false,
                    stage: 'no_response',
                    error: axiosError.message,
                    details: '请求已发送但未收到远端响应'
                });
            }

            // 其他错误
            console.error('axios 本地错误:', axiosError.message);
            return res.status(500).json({
                success: false,
                stage: 'axios_error',
                error: axiosError.message
            });
        }
        
        console.log('\nAPI响应状态:', response.status);
        console.log('API响应数据:', JSON.stringify(response.data, null, 2));
        try { fs.appendFileSync('debug.log', `\nRemote Response Status: ${response.status}\nRemote Response: ${JSON.stringify(response.data)}\n`); } catch(e){}

        // 4. 处理API响应：尝试从多个可能字段中解析图片URL
        const resp = response.data || {};
        let imageUrl = null;

        if (resp.Result && resp.Result.ImageURL) imageUrl = resp.Result.ImageURL;
        else if (resp.Result && resp.Result.Output && resp.Result.Output.image_url) imageUrl = resp.Result.Output.image_url;
        else if (resp.output && resp.output.image_url) imageUrl = resp.output.image_url;
        else if (resp.data && resp.data.image_url) imageUrl = resp.data.image_url;
        else if (resp.data && Array.isArray(resp.data) && resp.data.length > 0 && resp.data[0].url) imageUrl = resp.data[0].url;
        else if (resp.image_url) imageUrl = resp.image_url;

        if (imageUrl) {
            console.log('\n✅ 图片生成成功:', imageUrl);
            const out = { success: true, imageUrl: imageUrl, patterns: patterns, prompt: prompt, timestamp: new Date().toISOString() };
            try { fs.appendFileSync('debug.log', `\nReturning to client: ${JSON.stringify(out)}\n`); } catch(e){}
            return res.json(out);
        }

        // 若存在远端错误信息，返回并展示
        if (resp.ResponseMetadata && resp.ResponseMetadata.Error) {
            const error = resp.ResponseMetadata.Error;
            console.error('\n❌ API错误:', error.Code, '-', error.Message);
            try { fs.appendFileSync('debug.log', `\nRemote API Error: ${JSON.stringify(error)}\nFullResp: ${JSON.stringify(resp)}\n`); } catch(e){}
            return res.status(400).json({
                success: false,
                error: `${error.Code}: ${error.Message}`,
                details: resp
            });
        }

        console.error('\n❌ API返回格式错误，未找到图片URL字段:', resp);
        try { fs.appendFileSync('debug.log', `\nAPI 格式错误，未找到图片URL字段: ${JSON.stringify(resp)}\n`); } catch(e){}
        throw new Error('API返回格式错误，未找到图片URL字段');
    } catch (error) {
        // 如果远端返回了响应，使用远端的状态码和信息
        if (error.response) {
            console.error('\n❌ 生成图片失败，远端响应状态:', error.response.status);
            console.error('远端响应数据:', JSON.stringify(error.response.data, null, 2));

            return res.status(error.response.status).json({
                success: false,
                error: error.response.data && error.response.data.Message ? error.response.data.Message : error.message,
                details: error.response.data
            });
        }

        // 其他错误（如网络、超时等）
        console.error('\n❌ 生成图片失败:', error.message);
        console.error('错误堆栈:', error.stack);

        res.status(500).json({
            success: false,
            error: error.message || '生成图片失败',
            details: null
        });
    }
});

// 健康检查端点 - 用于验证服务是否正常运行
app.get('/health', (req, res) => {
    res.json({
        success: true,
        message: '马家窑纹样生成后端服务运行正常',
        timestamp: new Date().toISOString(),
        service: '马家窑纹样生成服务',
        version: '1.0.0'
    });
});

// 启动服务器
const server = app.listen(port, () => {
    console.log('\n========================================');
    console.log('🌋 马家窑纹样生成后端服务已启动');
    console.log('========================================');
    console.log(`📍 服务地址: http://localhost:${port}`);
    console.log(`🎨 API端点: http://localhost:${port}/generate-image`);
    console.log(`📊 健康检查: http://localhost:${port}/health`);
    console.log(`🔑 API Key: ${API_KEY}`);
    console.log('========================================');
    console.log('✅ 后端服务已准备就绪，可以接收前端请求');
    console.log('📝 前端请调用: POST http://localhost:3000/generate-image');
    console.log('========================================\n');
});

// 全局错误处理，确保未捕获的异常不会让进程挂起
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    // 这里可选择记录日志并干净退出，以便进程管理器重启
    // process.exit(1);
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception thrown:', err);
    // 建议在真实部署时优雅退出
    // process.exit(1);
});

process.on('SIGTERM', () => {
    console.log('SIGTERM received, shutting down gracefully');
    server.close(() => {
        console.log('Closed out remaining connections');
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    console.log('SIGINT received, shutting down gracefully');
    server.close(() => {
        console.log('Closed out remaining connections');
        process.exit(0);
    });
});

// 启动说明：
// 1. 安装依赖：npm install express axios cors
// 2. 启动服务：node server.js
// 3. 前端调用：POST http://localhost:3000/generate-image
// 4. 请求体：{ "patterns": ["漩涡纹", "波浪纹"] }
// 5. 返回：{ "success": true, "imageUrl": "生成的图片URL" }
