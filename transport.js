import createEngine from "./engine.mjs";

export async function connect() {
    const engine = await createEngine();
    const encoder = new TextEncoder();
    return async (slots, request) => {
        const inputs = [...slots, request].map(text => encoder.encode(text + "\0"));
        const length = inputs.reduce((total, bytes) => total + bytes.length, 0);
        const start = engine._malloc(length);
        if (!start) throw new Error("engine-unavailable");
        try {
            let offset = start;
            const pointers = inputs.map(bytes => {
                const address = offset;
                engine.HEAPU8.set(bytes, address);
                offset += bytes.length;
                return address;
            });
            const result = engine._garden_exchange(...pointers);
            return JSON.parse(engine.UTF8ToString(result));
        } finally {
            engine._free(start);
        }
    };
}
