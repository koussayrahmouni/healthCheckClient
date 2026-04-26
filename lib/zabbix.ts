import { Agent } from "undici";

const ZABBIX_URL = "https://zabbix.soprahronline.sopra/api_jsonrpc.php";

// ✅ correct way for Next.js / Node fetch
const dispatcher = new Agent({
    connect: {
        rejectUnauthorized: false,
    },
});

let authToken: string | null = null;

async function login() {
    const res = await fetch(ZABBIX_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            jsonrpc: "2.0",
            method: "user.login",
            params: {
                username: process.env.ZABBIX_USER,
                password: process.env.ZABBIX_PASSWORD,
            },
            id: 1,
        }),
        dispatcher, // ✅ FIXED
    } as any);

    const data = await res.json();

    console.log("🔐 Login response:", data);

    if (data.error) {
        throw new Error(`Zabbix login failed: ${data.error.message}`);
    }

    authToken = data.result;
}

export async function callZabbix(method: string, params: any = {}) {
    if (!authToken) {
        await login();
    }

    const cleanParams = Object.fromEntries(
        Object.entries(params).filter(([_, v]) => v !== undefined)
    );

    const payload = {
        jsonrpc: "2.0",
        method,
        params: cleanParams,
        auth: authToken,
        id: 1,
    };

    console.log("📤 Zabbix request:", payload);

    const res = await fetch(ZABBIX_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        dispatcher, // ✅ FIXED
    } as any);

    const data = await res.json();

    console.log("📥 Zabbix response:", data);

    if (data.error) {
        throw new Error(
            `Zabbix API error: ${data.error.message} (code ${data.error.code})`
        );
    }

    return data.result;
}