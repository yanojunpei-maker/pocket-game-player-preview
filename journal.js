// Serialize the short compare-and-write section across tabs. HTTP LAN origins
// can use IndexedDB readwrite transaction scheduling even without Web Locks.
let database;
async function openGate() {
    if (!database) {
        database = new Promise((resolve, reject) => {
            const request = indexedDB.open("pocket-game-player:save:v1:journal-gate", 1);
            request.onupgradeneeded = () => request.result.createObjectStore("gate");
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        }).catch(error => { database = undefined; throw error; });
    }
    return database;
}

export async function withJournalLock(commit) {
    if (navigator.locks?.request) return navigator.locks.request("pocket-game-player:save:v1:journal", commit);
    const db = await openGate();
    return new Promise((resolve, reject) => {
        const tx = db.transaction("gate", "readwrite");
        const ready = tx.objectStore("gate").get(0);
        ready.onsuccess = () => {
            try { commit(); }
            catch (error) { reject(error); }
        };
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error || new Error("storage-failure"));
    });
}
