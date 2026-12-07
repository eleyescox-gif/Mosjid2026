import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getDatabase, ref, set, get, onValue, runTransaction } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyDI4ih1VqmvLivlpTxbc4SMXmyorqAFLDI",
  authDomain: "gen-lang-client-0534190127.firebaseapp.com",
  databaseURL: "https://gen-lang-client-0534190127-default-rtdb.firebaseio.com",
  projectId: "gen-lang-client-0534190127",
  storageBucket: "gen-lang-client-0534190127.firebasestorage.app",
  messagingSenderId: "453483875559",
  appId: "1:453483875559:web:6a2c8b8a498c8df7f1a642"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// Reference for our unified state and automatic daily backups
const stateRef = ref(db, 'mosque_app_data/main_state');

function ensureArray(data) {
    if (Array.isArray(data)) return data.filter(Boolean);
    if (data && typeof data === 'object') return Object.values(data).filter(Boolean);
    return [];
}

// Merge two record arrays by `id` so a stale device NEVER wipes out newer cloud records
function mergeByIdPreservingCloud(localArr, cloudArr, resolver) {
    const localList = ensureArray(localArr);
    const cloudList = ensureArray(cloudArr);
    const map = new Map();

    // Start with cloud records so nothing newly added on another device is ever lost
    cloudList.forEach(item => {
        if (item && item.id) map.set(String(item.id), item);
    });

    // Overlay local records (using resolver if both exist)
    localList.forEach(item => {
        if (!item || !item.id) return;
        const key = String(item.id);
        if (map.has(key) && typeof resolver === 'function') {
            map.set(key, resolver(item, map.get(key)));
        } else {
            map.set(key, item);
        }
    });

    return Array.from(map.values());
}

// Automatically store one daily read-only backup snapshot on Firebase RTDB
async function ensureDailyCloudBackup(snapshotData) {
    try {
        const todayKey = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
        const localFlagKey = 'mosque_daily_backup_done_' + todayKey;
        if (localStorage.getItem(localFlagKey)) return;

        const backupRef = ref(db, `mosque_app_data/daily_backups/${todayKey}`);
        const existing = await get(backupRef);
        if (!existing.exists()) {
            await set(backupRef, {
                backed_up_at: new Date().toISOString(),
                members: ensureArray(snapshotData.members),
                transactions: ensureArray(snapshotData.transactions),
                subscriptions: ensureArray(snapshotData.subscriptions),
                settings: snapshotData.settings || {},
                committee: ensureArray(snapshotData.committee)
            });
            console.log(`Daily server backup saved for ${todayKey}`);
        }
        localStorage.setItem(localFlagKey, '1');
    } catch (err) {
        console.warn("Daily cloud backup skipped:", err);
    }
}

// Expose sync functions globally so app.js can use them
window.FirebaseSync = {
    isUploading: false,
    hasInitialSync: false,
    lastCloudUpdated: null,

    // Conflict-safe push to Realtime Database (prevents stale localStorage from wiping newer cloud data)
    pushState: async (stateObj, options = {}) => {
        const allowDeletion = Boolean(options && options.allowDeletion);

        // CRITICAL SAFETY GUARD: Never overwrite cloud database before receiving initial cloud snapshot!
        if (!window.FirebaseSync.hasInitialSync) {
            console.warn("Blocked pushState before initial cloud sync to prevent stale data overwrite.");
            return;
        }

        window.FirebaseSync.isUploading = true;
        try {
            const cleanState = JSON.parse(JSON.stringify(stateObj));
            // Strip client-only UI session fields so they never pollute shared cloud state
            delete cleanState.currentUser;
            delete cleanState.currentView;
            delete cleanState.activeMemberId;

            const result = await runTransaction(stateRef, (currentCloud) => {
                const nowIso = new Date().toISOString();

                if (!currentCloud || allowDeletion) {
                    cleanState.last_updated = nowIso;
                    return cleanState;
                }

                // Conflict-safe merge: preserve any transactions/members/subscriptions added on other devices
                const mergedTransactions = mergeByIdPreservingCloud(
                    cleanState.transactions,
                    currentCloud.transactions,
                    (localTx, cloudTx) => ({ ...cloudTx, ...localTx })
                );
                // Keep newest transactions first (matching app display order)
                mergedTransactions.sort((a, b) => {
                    const da = String(a.date || '');
                    const dbDate = String(b.date || '');
                    if (dbDate !== da) return dbDate.localeCompare(da);
                    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
                });

                const mergedMembers = mergeByIdPreservingCloud(
                    cleanState.members,
                    currentCloud.members,
                    (localM, cloudM) => ({ ...cloudM, ...localM })
                );

                const mergedSubscriptions = mergeByIdPreservingCloud(
                    cleanState.subscriptions,
                    currentCloud.subscriptions,
                    (localS, cloudS) => {
                        // Prefer whichever has higher paid amount unless local explicitly updated date later
                        const lPaid = parseFloat(localS.amount_paid || 0);
                        const cPaid = parseFloat(cloudS.amount_paid || 0);
                        if (cPaid > lPaid && !localS.last_payment_date) return cloudS;
                        return { ...cloudS, ...localS };
                    }
                );

                const mergedCommittee = ensureArray(cleanState.committee).length > 0
                    ? ensureArray(cleanState.committee)
                    : ensureArray(currentCloud.committee);

                // Merge recycle bin entries by deletedAt timestamp
                const binMap = new Map();
                ensureArray(currentCloud.global_recycle_bin).forEach(b => {
                    const k = b.deletedAt || b.deleted_at || JSON.stringify(b).slice(0, 60);
                    binMap.set(k, b);
                });
                ensureArray(cleanState.global_recycle_bin).forEach(b => {
                    const k = b.deletedAt || b.deleted_at || JSON.stringify(b).slice(0, 60);
                    binMap.set(k, b);
                });

                return {
                    ...currentCloud,
                    ...cleanState,
                    members: mergedMembers,
                    transactions: mergedTransactions,
                    subscriptions: mergedSubscriptions,
                    committee: mergedCommittee,
                    global_recycle_bin: Array.from(binMap.values()),
                    last_updated: nowIso
                };
            });

            if (result && result.committed && result.snapshot && result.snapshot.exists()) {
                const committedVal = result.snapshot.val();
                window.FirebaseSync.lastCloudUpdated = committedVal.last_updated || null;
                console.log("State safely synced to Realtime Database (conflict-protected)!");
                ensureDailyCloudBackup(committedVal);
            }
        } catch (error) {
            console.error("Error syncing state to Realtime Database:", error);
        } finally {
            window.FirebaseSync.isUploading = false;
        }
    },

    // Listen for changes from Realtime Database (real-time sync)
    listenState: (callback) => {
        onValue(stateRef, (snapshot) => {
            if (snapshot.exists()) {
                window.FirebaseSync.hasInitialSync = true;
                const data = snapshot.val();
                window.FirebaseSync.lastCloudUpdated = data.last_updated || null;
                if (window.FirebaseSync.isUploading) return;

                console.log("Received fresh state from Realtime Database!");
                callback(data);
                ensureDailyCloudBackup(data);
            } else {
                // Only initialize empty cloud DB if local state actually has real members
                window.FirebaseSync.hasInitialSync = true;
                console.log("No data found in Realtime Database yet.");
                if (window.state && Array.isArray(window.state.members) && window.state.members.length > 0 && window.FirebaseSync.pushState) {
                    window.FirebaseSync.pushState(window.state);
                }
            }
        }, (error) => {
            console.error("Error listening to Realtime Database:", error);
        });
    }
};

// Automatically start listening if window.syncStateFromCloud is defined
if (typeof window.syncStateFromCloud === 'function') {
    window.FirebaseSync.listenState(window.syncStateFromCloud);
}
