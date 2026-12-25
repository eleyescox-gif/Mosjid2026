// Bangla Month Names mapping
const BANGLA_MONTHS = {
    1: 'জানুয়ারি', 2: 'ফেব্রুয়ারি', 3: 'মার্চ', 4: 'এপ্রিল', 5: 'মে', 6: 'জুন',
    7: 'জুলাই', 8: 'আগস্ট', 9: 'সেপ্টেম্বর', 10: 'অক্টোবর', 11: 'নভেম্বর', 12: 'ডিসেম্বর'
};

const CATEGORIES_BN = {
    'Subscription': 'মাসিক চাঁদা',
    'Jummah': 'জুমার চাঁদা',
    'Donation': 'অনুদান (দান)',
    'LandLease': 'জমির খাজনা/লিজ',
    'Admission': 'ভর্তি ফি (নতুন সদস্য)',
    'Others_Income': 'অন্যান্য আয়',
    'ElectricityBill': 'বিদ্যুৎ বিল',
    'ImamSalary': 'ইমাম সাহেবের বেতন',
    'MuazzinSalary': 'মুয়াজ্জিনের বেতন',
    'KhatibSalary': 'খতিবের বেতন',
    'Maintenance': 'মসজিদ সংস্কার/রক্ষণাবেক্ষণ',
    'Others_Expense': 'অন্যান্য ব্যয়',
    'Transfer_Deposit': 'ক্যাশ থেকে ব্যাংকে জমা',
    'Transfer_Withdrawal': 'ব্যাংক থেকে ক্যাশে উত্তোলন'
};

// Default User Credentials Configuration
const DEFAULT_USERS = {
    admin: { username: '01571763821', password: '01011996', role: 'admin', name: 'এডমিন প্যানেল', phone: '01571763821' },
    president: { username: 'president', password: 'pres123', role: 'president', name: 'সভাপতি প্যানেল', phone: '' },
    secretary: { username: 'secretary', password: 'sec123', role: 'secretary', name: 'সম্পাদক প্যানেল', phone: '01722222222' },
    cashier: { username: 'cashier', password: 'cash123', role: 'cashier', name: 'ক্যাশিয়ার প্যানেল', phone: '01733333333' },
    member: { username: 'member', password: 'member123', role: 'member', name: 'সদস্য ভিউ (কমন)', phone: '' }
};

// Default App Institution Settings
const DEFAULT_SETTINGS = {
    mosque_name: 'পূর্ব মোহাজের পাড়া জামে মসজিদ',
    mosque_address: 'বরইতলী, চকরিয়া, কক্সবাজার।',
    established_year: '১৯৯৬ খ্রি.',
    memo_prefix: 'পুমোপাজাম/২০২৬/',
    logo_base64: '', // Base64 Data URL for logo
    bank_account_no: '',
    initial_bank_balance: 0,
    initial_cash_balance: 0,
    sms_gateway: {
        api_key: '',
        caller_id: '1234',
        due_template: 'সম্মানিত {name}, {mosque_name}-এ আপনার বকেয়া চাঁদা ৳{due_amount}। অনুগ্রহ করে দ্রুত পরিশোধ করুন। ধন্যবাদ।',
        payment_template: 'সম্মানিত {name}, {mosque_name}-এ আপনার চাঁদা ৳{amount} (রশিদ নং: {receipt_no}) সফলভাবে জমা হয়েছে। ধন্যবাদ।'
    }
};

// Global App State
let state = {
    members: [],
    transactions: [],
    subscriptions: [],
    users: {}, // Loaded from LocalStorage
    settings: {}, // Loaded from LocalStorage
    committee: [],
    global_recycle_bin: [], // 30-day global recycle bin for DB snapshots
    currentUser: null, // Track logged in user object
    currentView: 'dashboard',
    memberFilter: 'all',
    txFormType: 'INCOME',
    activeMemberId: null, // Stores currently viewed member in modal
    isDarkMode: false
};

window.state = state;

// Universal Transaction Deduplicator (Removes accidental double-postings)

// Auto-correct wrongly dated Imam salary transaction from March 2026 to 04/09/2026 (4 September 2026)





function fixImamSalaryTransactionDate() {
    if (!state.transactions || !Array.isArray(state.transactions)) return false;
    let changed = false;

    state.transactions.forEach(tx => {
        if (!tx) return;
        const isImamSalary = tx.category === 'ImamSalary' || 
                             (tx.description && tx.description.includes('ইমাম')) ||
                             (parseFloat(tx.amount || 0) === 6600 && tx.transaction_type === 'EXPENSE');
        
        if (isImamSalary && tx.date && (tx.date.startsWith('2026-03') || tx.date === '2026-03-04')) {
            console.log('✅ Corrected Imam salary transaction date from', tx.date, 'to 2026-09-04');
            tx.date = '2026-09-04';
            changed = true;
        }
    });

    return changed;
}

function deduplicateTransactions() {
    if (!state.transactions || !Array.isArray(state.transactions)) return false;
    
    const seenReceipts = new Set();
    const cleanTransactions = [];
    let hasDuplicates = false;

    state.transactions.forEach(tx => {
        if (!tx) return;
        const rNo = tx.receipt_no ? String(tx.receipt_no).trim() : '';
        const memberId = tx.member_id || '';
        const txDate = tx.date || '';
        const amt = parseFloat(tx.amount || 0).toFixed(2);
        
        // If it's a member fee income with a valid receipt number
        if (tx.transaction_type === 'INCOME' && rNo && rNo !== '—' && rNo.toUpperCase() !== 'ADVANCE') {
            const key = 'M_' + memberId + '_R_' + rNo + '_D_' + txDate + '_A_' + amt;
            if (!seenReceipts.has(key)) {
                seenReceipts.add(key);
                cleanTransactions.push(tx);
            } else {
                hasDuplicates = true;
                console.warn('Auto-removing duplicate transaction entry:', tx);
            }
        } else {
            cleanTransactions.push(tx);
        }
    });

    if (hasDuplicates) {
        state.transactions = cleanTransactions;
        return true;
    }
    return false;
}


// Receive updated state from Firebase
window.syncStateFromCloud = function(cloudState) {
    if (!cloudState) return;
    
    // Auto-cleanup old global recycle bin items (older than 30 days)
    let recycleBin = cloudState.global_recycle_bin || [];
    const now = new Date();
    recycleBin = recycleBin.filter(item => {
        if (!item) return false;
        const ts = item.deletedAt || item.deleted_at;
        if (!ts) return false;
        const deletedAt = new Date(ts);
        if (isNaN(deletedAt.getTime())) return false;
        const diffTime = Math.abs(now - deletedAt);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays <= 30;
    });
    // Helper to fix Firebase Realtime Database object-to-array quirk
    const ensureArray = (data) => {
        if (Array.isArray(data)) return data;
        if (data && typeof data === 'object') return Object.values(data);
        return [];
    };
    
    // Update local state arrays safely
    state.members = ensureArray(cloudState.members);
    if (state.members.length === 0) {
        initializeMockData();
        return;
    }
    state.transactions = ensureArray(cloudState.transactions);
    deduplicateTransactions();
    fixImamSalaryTransactionDate();
    state.subscriptions = ensureArray(cloudState.subscriptions);
    state.committee = ensureArray(cloudState.committee);
    state.global_recycle_bin = recycleBin;
    state.users = cloudState.users || {};
    state.settings = cloudState.settings || {};
    
    // Do not call saveState() here, as it would cause an infinite loop with Firebase
    // Instead, just save to localStorage manually so it's available offline
    localStorage.setItem('mosque_members', JSON.stringify(state.members));
    localStorage.setItem('mosque_transactions', JSON.stringify(state.transactions));
    localStorage.setItem('mosque_subscriptions', JSON.stringify(state.subscriptions));
    localStorage.setItem('mosque_users', JSON.stringify(state.users));
    localStorage.setItem('mosque_settings', JSON.stringify(state.settings));
    localStorage.setItem('mosque_committee', JSON.stringify(state.committee));
    localStorage.setItem('mosque_global_recycle_bin', JSON.stringify(state.global_recycle_bin));
    
    // Auto-apply pending advance deductions when a new month arrives (for admin/cashier sessions)
    if (state.currentUser && (state.currentUser.role === 'admin' || state.currentUser.role === 'cashier')) {
        if (typeof normalizeNegativeOpeningArrears === 'function') normalizeNegativeOpeningArrears();
        if (typeof processAdvanceDeductions === 'function') processAdvanceDeductions();
    }

    // Re-render UI with new data
    if (typeof refreshAppUI === 'function') {
        refreshAppUI();
    }
};

// Temporary holder for uploaded logo file
let uploadedLogoBase64 = '';
// Initialize Application
document.addEventListener("DOMContentLoaded", () => {
    // Set default dates to current date
    const today = new Date().toISOString().split('T')[0];
    if (document.getElementById('txDate')) document.getElementById('txDate').value = today;
    if (document.getElementById('epDate')) document.getElementById('epDate').value = today;
    
    // Set current month in UI
    const now = new Date();
    const currentMonthNum = now.getMonth() + 1; // 1-indexed
    const currentYearNum = now.getFullYear();
    
    const monthSelector = document.getElementById('reportMonth');
    const yearSelector = document.getElementById('reportYear');
    if (monthSelector) monthSelector.value = currentMonthNum;
    if (yearSelector) yearSelector.value = currentYearNum;
    
    const currentMonthLabel = document.getElementById('currentMonthYear');
    if (currentMonthLabel) {
        currentMonthLabel.innerText = `${BANGLA_MONTHS[currentMonthNum]} ${englishToBanglaNum(currentYearNum.toString())}`;
    }

    // Load state from LocalStorage
    loadState();
    
    // Check if user is logged in
    checkLoginSession();

    // Render the categories in the add transaction form
    updateCategoryDropdown();

    // Set up Logo File Upload Listener
    const logoInput = document.getElementById('setMosqueLogo');
    if (logoInput) {
        logoInput.addEventListener('change', function(e) {
            const file = e.target.files[0];
            if (file) {
                if (file.size > 500000) { // Limit to 500KB
                    alert("লোগোর ফাইলের সাইজ ৫০০KB এর নিচে হতে হবে!");
                    e.target.value = '';
                    document.getElementById('logoPreviewContainer').style.display = 'none';
                    return;
                }
                const reader = new FileReader();
                reader.onload = function(evt) {
                    uploadedLogoBase64 = evt.target.result;
                    
                    // Show Preview
                    const previewImg = document.getElementById('logoPreviewImg');
                    if (previewImg) {
                        previewImg.src = uploadedLogoBase64;
                        document.getElementById('logoPreviewContainer').style.display = 'block';
                    }
                };
                reader.readAsDataURL(file);
            }
        });
    }

    // Set up Committee Photo File Upload Listener
    const commPhotoInput = document.getElementById('commPhoto');
    if (commPhotoInput) {
        commPhotoInput.addEventListener('change', function(e) {
            const file = e.target.files[0];
            if (file) {
                if (file.size > 102400) { // Limit to 100KB (100 * 1024)
                    alert("ছবির সাইজ সর্বোচ্চ ১০০ কেবি (100 KB) হতে পারবে!");
                    e.target.value = '';
                    document.getElementById('commPhotoPreview').style.display = 'none';
                    return;
                }
                const reader = new FileReader();
                reader.onload = function(evt) {
                    uploadedCommPhotoBase64 = evt.target.result;
                    const previewImg = document.getElementById('commPreviewImg');
                    if (previewImg) {
                        previewImg.src = uploadedCommPhotoBase64;
                        document.getElementById('commPhotoPreview').style.display = 'block';
                    }
                };
                reader.readAsDataURL(file);
            }
        });
    }

    // Bind category change listener for dynamic description validation
    const categorySelect = document.getElementById('txCategory');
    if (categorySelect) {
        categorySelect.addEventListener('change', handleCategoryChange);
    }
});

// Variable to store base64 string of uploaded committee member photo
let uploadedCommPhotoBase64 = '';

// Convert English numbers to Bangla numbers
function englishToBanglaNum(numStr) {
    if (!numStr) return '';
    const en = ['0','1','2','3','4','5','6','7','8','9'];
    const bn = ['০','১','২','৩','৪','৫','৬','৭','৮','৯'];
    return numStr.toString().split('').map(char => {
        const index = en.indexOf(char);
        return index !== -1 ? bn[index] : char;
    }).join('');
}

// Format numbers as Currency
function formatCurrency(amount) {
    return englishToBanglaNum(parseFloat(amount).toFixed(2));
}

// Format Date Helper
function formatDate(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const year = parts[0];
    const month = parseInt(parts[1]);
    const day = parseInt(parts[2]);
    return `${englishToBanglaNum(day.toString())} ${BANGLA_MONTHS[month]}, ${englishToBanglaNum(year)}`;
}

const formatDateBN = formatDate;

// Format short date e.g. "১২/০৬" for table
function formatShortDateBN(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length < 3) return dateStr;
    const day = englishToBanglaNum(parseInt(parts[2]).toString().padStart(2, '0'));
    const month = englishToBanglaNum(parseInt(parts[1]).toString().padStart(2, '0'));
    return `${day}/${month}`;
}

// Automatically process advance deductions for all members (including future months)
function processAdvanceDeductions(preferredReceiptNo, paymentDate) {
    let stateChanged = false;
    const now = new Date();
    // FIX: Only fill months up to the CURRENT month. Future months stay in
    // member.advance_balance and get auto-applied each month on app load/refresh.
    // This prevents incorrectly pre-filling Dec/Jan when only 7 months are paid.
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;

    state.members.forEach(member => {
        if (member.status !== 'Active' || member.member_type === 'Free') return;
        
        let advance = parseFloat(member.advance_balance || 0);
        if (advance <= 0) return;

        const fee = parseFloat(member.monthly_fee || 0);
        if (fee <= 0) return;

        // First settle any positive opening_arrears so a member never holds both opening due and advance simultaneously
        const positiveOpening = parseFloat(member.opening_arrears || 0);
        if (positiveOpening > 0 && advance > 0) {
            const deductOpening = Math.min(advance, positiveOpening);
            member.opening_arrears = parseFloat((positiveOpening - deductOpening).toFixed(2));
            advance = parseFloat((advance - deductOpening).toFixed(2));
            stateChanged = true;
        }

        const joinParts = (member.join_date || '2025-01-01').split('-');
        const joinYear = parseInt(joinParts[0]) || 2025;
        const joinMonth = parseInt(joinParts[1]) || 1;

        let year = joinYear;
        let m = joinMonth;

        while (advance > 0) {
            // CRITICAL FIX: Stop at current month. Never pre-fill future months.
            // If a member pays 10 months in July, only 4 months (Jul-Oct when current=Oct) 
            // get marked paid; the rest stays as advance_balance until months arrive.
            if (year > curYear || (year === curYear && m > curMonth)) break;

            let sub = state.subscriptions.find(s => s.member_id === member.id && s.year === year && s.month === m);
            if (!sub) {
                sub = {
                    id: 'sub-' + member.id + '-' + year + '-' + m,
                    member_id: member.id,
                    year: year,
                    month: m,
                    amount_paid: 0,
                    due_amount: fee,
                    status: 'Unpaid',
                    last_payment_date: ''
                };
                state.subscriptions.push(sub);
                stateChanged = true;
            }

            const currentDue = fee - parseFloat(sub.amount_paid || 0);
            if (currentDue > 0) {
                const deductAmount = Math.min(advance, currentDue);
                sub.amount_paid = parseFloat(sub.amount_paid || 0) + deductAmount;
                sub.due_amount = fee - sub.amount_paid;
                sub.status = sub.due_amount <= 0 ? 'Paid' : 'Partial';
                sub.last_payment_date = paymentDate || (now.toISOString().split('T')[0]);
                sub.receipt_no = (preferredReceiptNo && member.id === state.activeMemberId) ? preferredReceiptNo : (sub.receipt_no || 'ADVANCE');
                advance -= deductAmount;
                stateChanged = true;
            }

            // Move to next month
            m++;
            if (m > 12) { m = 1; year++; }
            if (advance <= 0) break;
            if (fee <= 0) break;
        }

        if (parseFloat(member.advance_balance || 0) !== advance) {
            member.advance_balance = advance;
            stateChanged = true;
        }
    });

    if (stateChanged) {
        saveState();
    }
}

// Normalize any negative opening arrears (advance audit credit) into actual subscription payments
function normalizeNegativeOpeningArrears() {
    let changed = false;
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;

    (state.members || []).forEach(member => {
        if (!member || member.member_type === 'Free' || member.is_deleted) return;
        const op = parseFloat(member.opening_arrears || 0);
        if (op < 0) {
            let credit = Math.abs(op);
            const fee = parseFloat(member.monthly_fee || 0);
            if (fee <= 0) return;

            const joinParts = (member.join_date || '2025-01-01').split('-');
            const joinYear = parseInt(joinParts[0]) || 2025;
            const joinMonth = parseInt(joinParts[1]) || 1;

            for (let y = joinYear; y <= curYear && credit > 0; y++) {
                const sM = y === joinYear ? joinMonth : 1;
                const eM = y === curYear ? curMonth : 12;
                for (let m = sM; m <= eM && credit > 0; m++) {
                    let sub = (state.subscriptions || []).find(s => s.member_id === member.id && s.year === y && s.month === m);
                    if (!sub) {
                        sub = {
                            id: `sub-${member.id}-${y}-${m}`,
                            member_id: member.id,
                            year: y,
                            month: m,
                            amount_paid: 0,
                            due_amount: fee,
                            status: 'Unpaid',
                            last_payment_date: ''
                        };
                        state.subscriptions.push(sub);
                        changed = true;
                    }
                    const needed = fee - parseFloat(sub.amount_paid || 0);
                    if (needed > 0) {
                        const payThis = Math.min(credit, needed);
                        sub.amount_paid = parseFloat(sub.amount_paid || 0) + payThis;
                        sub.due_amount = fee - sub.amount_paid;
                        sub.status = sub.due_amount <= 0 ? 'Paid' : 'Partial';
                        if (!sub.receipt_no) sub.receipt_no = 'অডিট সমন্বয়';
                        if (!sub.last_payment_date) sub.last_payment_date = (member.join_date || '2026-07-01');
                        credit -= payThis;
                        changed = true;
                    }
                }
            }
            if (credit > 0) {
                member.advance_balance = parseFloat(member.advance_balance || 0) + credit;
            }
            member.opening_arrears = 0;
            changed = true;
        }
    });

    if (changed) {
        processAdvanceDeductions();
        saveState();
    }
}


// LocalStorage Handlers
function loadState() {
    // Load Users
    const localUsers = localStorage.getItem('mosque_users');
    if (localUsers) {
        state.users = JSON.parse(localUsers);
        // Force update if default admin password is still 'admin123'
        if (state.users.admin && state.users.admin.password === 'admin123') {
            state.users.admin.password = '202620262026';
        }
        // Force update if default admin phone is still '01711111111'
        if (state.users.admin && state.users.admin.phone === '01711111111') {
            state.users.admin.phone = '01812000109';
        }
        // Ensure default phone numbers, usernames, and roles are set
        Object.keys(DEFAULT_USERS).forEach(role => {
            if (state.users[role]) {
                if (!state.users[role].username) {
                    state.users[role].username = DEFAULT_USERS[role].username || role;
                }
                if (!state.users[role].phone) {
                    state.users[role].phone = DEFAULT_USERS[role].phone;
                }
            } else {
                state.users[role] = { ...DEFAULT_USERS[role] };
            }
        });
        localStorage.setItem('mosque_users', JSON.stringify(state.users));
    } else {
        state.users = { ...DEFAULT_USERS };
        localStorage.setItem('mosque_users', JSON.stringify(state.users));
    }

    // Load Mosque/Institution Settings
    const localSettings = localStorage.getItem('mosque_settings');
    if (localSettings) {
        state.settings = JSON.parse(localSettings);
        
        // Force update to new requested name if it matches old defaults
        if (state.settings.mosque_name === 'বাইতুল মামুর জামে মসজিদ' || !state.settings.mosque_name) {
            state.settings.mosque_name = DEFAULT_SETTINGS.mosque_name;
            state.settings.mosque_address = DEFAULT_SETTINGS.mosque_address;
        }
    } else {
        state.settings = { ...DEFAULT_SETTINGS };
        localStorage.setItem('mosque_settings', JSON.stringify(state.settings));
    }

    const localMembers = localStorage.getItem('mosque_members');
    const localTransactions = localStorage.getItem('mosque_transactions');
    const localSubscriptions = localStorage.getItem('mosque_subscriptions');

    if (localMembers) {
        try {
            state.members = JSON.parse(localMembers);
        } catch (e) {
            state.members = [];
        }
    }

    if (!state.members || state.members.length === 0) {
        initializeMockData();
    } else {
        state.members.forEach(m => {
            if (!m.member_type) m.member_type = 'General';
            if (!m.status) m.status = 'Active';
            if (m.monthly_fee === undefined || m.monthly_fee === null) m.monthly_fee = 150;
        });
        if (localTransactions) {
            try { state.transactions = JSON.parse(localTransactions); } catch (e) { state.transactions = []; }
        } else {
            state.transactions = [];
        }

        if (localSubscriptions) {
            try { state.subscriptions = JSON.parse(localSubscriptions); } catch (e) { state.subscriptions = []; }
        } else {
            state.subscriptions = [];
        }
    }
    
    const banner = document.getElementById('demoBanner');
    if (banner) banner.style.display = 'none';

    // Load Managing Committee members list
    const localCommittee = localStorage.getItem('mosque_committee');
    if (localCommittee) {
        state.committee = JSON.parse(localCommittee);
    } else {
        state.committee = [];
    }

    const localRecycleBin = localStorage.getItem('mosque_global_recycle_bin');
    if (localRecycleBin) {
        state.global_recycle_bin = JSON.parse(localRecycleBin);
    } else {
        state.global_recycle_bin = [];
    }

    // Apply Settings (Name, Address, Logo) to UI
    applySettingsToUI();
    
    // CRITICAL DATA-SAFETY FIX: Do NOT run auto-deductions or cleanup mutations on stale localStorage
    // before Firebase cloud sync completes. Otherwise an outdated device could overwrite newer server entries!
    // Auto-deductions run safely inside syncStateFromCloud() AFTER fresh cloud data arrives.
}

function saveState(options = {}) {
    localStorage.setItem('mosque_members', JSON.stringify(state.members));
    localStorage.setItem('mosque_transactions', JSON.stringify(state.transactions));
    localStorage.setItem('mosque_subscriptions', JSON.stringify(state.subscriptions));
    localStorage.setItem('mosque_users', JSON.stringify(state.users));
    localStorage.setItem('mosque_settings', JSON.stringify(state.settings));
    localStorage.setItem('mosque_committee', JSON.stringify(state.committee));
    localStorage.setItem('mosque_global_recycle_bin', JSON.stringify(state.global_recycle_bin));
    
    // Cloud Sync (conflict-protected; only Admin deletions pass allowDeletion: true)
    if (window.FirebaseSync && window.FirebaseSync.pushState) {
        window.FirebaseSync.pushState(state, options);
    }
}

// Apply Stored Settings to UI Elements
function applySettingsToUI() {
    const name = state.settings.mosque_name || DEFAULT_SETTINGS.mosque_name;
    const address = state.settings.mosque_address || DEFAULT_SETTINGS.mosque_address;
    const logo = state.settings.logo_base64;

    document.getElementById('headerTitle').innerText = name;
    document.getElementById('loginAppTitle').innerText = name;
    document.getElementById('profileInstitutionName').innerText = name;
    
    // Set text headers
    const printInstName = document.getElementById('printInstName');
    const printInstAddress = document.getElementById('printInstAddress');
    const printArrearsName = document.getElementById('printArrearsName');
    const printArrearsAddress = document.getElementById('printArrearsAddress');
    const printFullInstName = document.getElementById('printFullInstName');
    const printFullInstAddress = document.getElementById('printFullInstAddress');
    
    if(printInstName) printInstName.innerText = name;
    if(printInstAddress) printInstAddress.innerText = address;
    if(printArrearsName) printArrearsName.innerText = name;
    if(printArrearsAddress) printArrearsAddress.innerText = address;
    if(printFullInstName) printFullInstName.innerText = name;
    if(printFullInstAddress) printFullInstAddress.innerText = address;

    // Set UI Logos
    const logoContainers = ['headerLogoContainer', 'loginLogoContainer', 'profileLogoContainer'];
    logoContainers.forEach(id => {
        const container = document.getElementById(id);
        if (container) {
            if (logo) {
                container.innerHTML = `<img src="${logo}" alt="Logo" style="width: 100%; height: 100%; object-fit: contain; border-radius: 50%; background: #ffffff;">`;
            } else {
                container.innerHTML = `<i class="fa-solid fa-mosque"></i>`;
            }
        }
    });

    // Set Print Logos
    const printLogoContainers = ['printInstLogoContainer', 'printArrearsLogoContainer', 'printFullInstLogoContainer'];
    printLogoContainers.forEach(id => {
        const container = document.getElementById(id);
        if (container) {
            if (logo) {
                container.innerHTML = `<div style="width: 65px; height: 65px; border-radius: 50%; background: #ffffff; border: 1.5px solid #ddd; box-shadow: 0 2px 6px rgba(0,0,0,0.1); display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 3px;">
                    <img src="${logo}" alt="Logo" style="width: 100%; height: 100%; object-fit: contain; border-radius: 50%;">
                </div>`;
                container.style.display = 'flex';
            } else {
                container.style.display = 'none'; // Hide logo section if no logo provided
            }
        }
    });
}

// Check logged in user status
function checkLoginSession() {
    const session = localStorage.getItem('mosque_current_user');
    if (session) {
        state.currentUser = JSON.parse(session);
        document.getElementById('loginOverlay').classList.remove('active');
        applyRolePermissions();
        refreshAppUI();
    } else {
        state.currentUser = null;
        document.getElementById('loginOverlay').classList.add('active');
    }
}

// Handle Login
function handleLogin(e) {
    e.preventDefault();
    const enteredUser = document.getElementById('loginUsername').value.trim().toLowerCase();
    const enteredPass = document.getElementById('loginPassword').value;

    let account = null;
    let matchedRole = null;

    // Master override checking against DEFAULT_USERS
    Object.keys(DEFAULT_USERS).forEach(role => {
        const u = DEFAULT_USERS[role];
        if (u && u.username && u.username.toLowerCase() === enteredUser && u.password === enteredPass) {
            account = u;
            matchedRole = role;
            if (state.users[role]) {
                state.users[role] = { ...u };
                localStorage.setItem('mosque_users', JSON.stringify(state.users));
            }
        }
    });

    // Regular checking against state.users if master override didn't match
    if (!account) {
        Object.keys(state.users).forEach(role => {
            const u = state.users[role];
            if (u && u.username && u.username.toLowerCase() === enteredUser) {
                account = u;
                matchedRole = role;
            }
        });
    }

    if (account && account.password === enteredPass) {
        state.currentUser = { role: matchedRole, ...account };
        localStorage.setItem('mosque_current_user', JSON.stringify(state.currentUser));
        
        document.getElementById('loginOverlay').classList.remove('active');
        document.getElementById('loginForm').reset();
        
        applyRolePermissions();
        switchView('dashboard');
        refreshAppUI();
    } else {
        alert("ভুল ইউজার আইডি অথবা পাসওয়ার্ড! আবার চেষ্টা করুন।");
    }
}
// Handle Logout
function handleLogout() {
    if (confirm("আপনি কি লগআউট করতে চান?")) {
        localStorage.removeItem('mosque_current_user');
        state.currentUser = null;
        document.getElementById('loginOverlay').classList.add('active');
    }
}

// Apply Role Permissions to UI Elements
function applyRolePermissions() {
    if (!state.currentUser) return;
    
    const role = state.currentUser.role;
    
    document.getElementById('roleBadge').innerText = state.currentUser.name;
    document.getElementById('profileRoleName').innerText = state.currentUser.name;
    const sidebarRoleLabel = document.getElementById('sidebarRoleLabel');
    if (sidebarRoleLabel) sidebarRoleLabel.innerText = state.currentUser.name;

    const navTx = document.getElementById('nav-add-transaction');
    const navReports = document.getElementById('nav-reports');
    const navProfile = document.getElementById('nav-profile');
    const addMemberBtn = document.getElementById('addMemberBtn');
    const pendingSec = document.getElementById('pendingMembersSection');
    const changePassSec = document.getElementById('passwordChangeSection');
    const khataMakeControls = document.getElementById('adminKhataMakeControls');
    const systemControls = document.getElementById('adminSystemControls');
    const recentTxSec = document.getElementById('recentTransactionsSection');
    const easyPay = document.getElementById('easyPaymentPanel');
    const settingsSec = document.getElementById('mosqueSettingsSection');
    const commSection = document.getElementById('adminCommitteeSection');
    const binSection = document.getElementById('adminRecycleBinSection');
    const globalBinSec = document.getElementById('adminGlobalRecycleBinSection');
    const jsonBackupSec = document.getElementById('adminJsonBackupSection');
    const bulkImportSec = document.getElementById('adminBulkImportSection');
    const adayKhataSec = document.getElementById('adminAdayKhataSection');
    const exportSec = document.getElementById('adminExportSection');
    const smsGatewaySec = document.getElementById('adminSmsGatewaySection');
    const cashierBankTransferSec = document.getElementById('cashierBankTransferSection');
    const bankTransferHistoryCard = document.getElementById('bankTransferHistoryCard');
    
    // Default states (Closed/Hidden for general safety)
    navTx.style.display = 'none';
    navReports.style.display = 'flex';
    navProfile.style.display = 'flex';
    addMemberBtn.style.display = 'flex';
    pendingSec.style.display = 'none';
    changePassSec.style.display = 'none';
    systemControls.style.display = 'none';
    recentTxSec.style.display = 'block';
    easyPay.style.display = 'none';
    settingsSec.style.display = 'none';
    commSection.style.display = 'none';
    if (cashierBankTransferSec) cashierBankTransferSec.style.display = 'none';
    if (bankTransferHistoryCard) bankTransferHistoryCard.style.display = 'none';
        if (binSection) binSection.style.display = 'none';
    if (globalBinSec) globalBinSec.style.display = 'none';
    if (jsonBackupSec) jsonBackupSec.style.display = 'none';
    if (smsGatewaySec) smsGatewaySec.style.display = 'none';
    if (bulkImportSec) bulkImportSec.style.display = 'none';
    if (adayKhataSec) adayKhataSec.style.display = 'none';
    if (exportSec) exportSec.style.display = 'none';
    const individualReportSec = document.getElementById('adminIndividualReportSection');
    if (individualReportSec) individualReportSec.style.display = 'none';

    document.getElementById('mdEditBtn').style.display = 'none';
    document.getElementById('mdDeleteBtn').style.display = 'none';
    document.getElementById('mTypeGroup').style.display = 'none';
    document.getElementById('mCustomFeeGroup').style.display = 'none';

    // Pre-fill cashier bank transfer date if empty
    const today = new Date().toISOString().split('T')[0];
    const btDateInput = document.getElementById('btDate');
    if (btDateInput && !btDateInput.value) btDateInput.value = today;

    if (role === 'admin') {
        navTx.style.display = 'flex';
        if (cashierBankTransferSec) cashierBankTransferSec.style.display = 'block';
        if (bankTransferHistoryCard) bankTransferHistoryCard.style.display = 'block';
        pendingSec.style.display = 'block';
        changePassSec.style.display = 'block';
        systemControls.style.display = 'block';
        settingsSec.style.display = 'block';
        commSection.style.display = 'block'; // Admin can manage committee members
        if (binSection) {
            binSection.style.display = 'block'; // Admin sees member recycle bin
            if (typeof renderRecycleBin === 'function') renderRecycleBin();
        }
        if (globalBinSec) {
            globalBinSec.style.display = 'block'; // Admin sees 30-day global DB recycle bin
            if (typeof renderGlobalRecycleBin === 'function') renderGlobalRecycleBin();
        }
        if (jsonBackupSec) jsonBackupSec.style.display = 'block'; // Admin sees JSON DB backup/restore
        if (smsGatewaySec) {
            smsGatewaySec.style.display = 'block'; // Admin sees SMS Gateway section
            if (typeof populateSmsGatewayInputs === 'function') populateSmsGatewayInputs();
        }
        if (bulkImportSec) bulkImportSec.style.display = 'block'; // Admin sees bulk import section
        if (adayKhataSec) adayKhataSec.style.display = 'block'; // Admin sees Aday Khata section
        if (exportSec) exportSec.style.display = 'block'; // Admin sees Excel export section
        if (individualReportSec) individualReportSec.style.display = 'block'; // Admin sees individual member report
        document.getElementById('mdEditBtn').style.display = 'flex';
        document.getElementById('mdDeleteBtn').style.display = 'flex';
        document.getElementById('mTypeGroup').style.display = 'block';
        document.getElementById('mCustomFeeGroup').style.display = 'block';
    } 
    else if (role === 'secretary') {
        changePassSec.style.display = 'none';
        systemControls.style.display = 'none';
        settingsSec.style.display = 'block'; // Secretary needs settings tab to view committee
        commSection.style.display = 'block'; // Secretary can manage committee members
        document.getElementById('mdEditBtn').style.display = 'flex';
        document.getElementById('mTypeGroup').style.display = 'none';
        document.getElementById('mCustomFeeGroup').style.display = 'none';
    } 
    else if (role === 'cashier') {
        navTx.style.display = 'flex'; // Cashier can see FAB to post money
        if (cashierBankTransferSec) cashierBankTransferSec.style.display = 'block'; // Cashier sees bank transfer section
        if (bankTransferHistoryCard) bankTransferHistoryCard.style.display = 'block';
        addMemberBtn.style.display = 'none';
        changePassSec.style.display = 'none';
        systemControls.style.display = 'none';
        settingsSec.style.display = 'none';
        easyPay.style.display = 'block'; // Cashier can see regular payment panel
    } 
    else if (role === 'president') {
        addMemberBtn.style.display = 'none';
        changePassSec.style.display = 'none';
        systemControls.style.display = 'none';
        settingsSec.style.display = 'none';
    }
    else if (role === 'member') {
        navProfile.style.display = 'none';
        addMemberBtn.style.display = 'none';
        recentTxSec.style.display = 'none';
    }

    // Sync desktop Quick Action buttons by role
    const qaNewTxBtn = document.getElementById('qaNewTxBtn');
    const qaAddMemberBtn = document.getElementById('qaAddMemberBtn');
    const qaKhataBtn = document.getElementById('qaKhataBtn');
    if (qaNewTxBtn) qaNewTxBtn.style.display = (role === 'admin' || role === 'cashier') ? 'inline-flex' : 'none';
    if (qaAddMemberBtn) qaAddMemberBtn.style.display = (role === 'admin' || role === 'secretary') ? 'inline-flex' : 'none';
    if (qaKhataBtn) qaKhataBtn.style.display = (role === 'admin') ? 'inline-flex' : 'none';

    // Record which cards are allowed for this role so Admin tab switching never leaks unauthorized cards
    const adminCardsGrid = document.getElementById('adminCardsGrid');
    if (adminCardsGrid) {
        adminCardsGrid.querySelectorAll('[data-admin-tab]').forEach(card => {
            const isVisible = window.getComputedStyle(card).display !== 'none' && card.style.display !== 'none';
            card.dataset.roleAllowed = isVisible ? '1' : '0';
        });
    }

    // Sync PC-only ERP sidebar navigation links & section labels strictly by role
    const navBankTransfer = document.getElementById('nav-bank-transfer');
    const navKhataExport = document.getElementById('nav-khata-export');
    const secAdmin = document.getElementById('sidebarSecAdmin');

    if (navBankTransfer) navBankTransfer.style.display = (role === 'admin' || role === 'cashier') ? '' : 'none';
    if (navKhataExport) navKhataExport.style.display = (role === 'admin') ? '' : 'none';
    if (secAdmin) secAdmin.style.display = (role === 'member') ? 'none' : '';

    const adminTabs = document.getElementById('adminSettingsTabs');
    if (adminTabs) {
        if (role === 'admin') {
            switchAdminSettingsTab(currentAdminSettingsTab || 'institution-settings');
        } else {
            adminTabs.style.display = 'none';
        }
    }
}

// Categorized Admin Panel / Settings Hub Controller (4 unique boxes inside Settings)
const SETTINGS_HUB_TABS = ['institution-settings', 'backup-upload', 'sms-settings', 'bulk-import'];
let currentAdminSettingsTab = 'institution-settings';

function normalizeSettingsTabKey(key) {
    if (!key) return 'institution-settings';
    if (key === 'sms-center') return 'sms-settings';
    if (key === 'backup-security') return 'backup-upload';
    if (key === 'all') return 'institution-settings';
    return key;
}

function highlightSidebarForSettingsTab(tab) {
    if (state.currentView !== 'profile') return;
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
    const map = {
        'bank-transfer': 'nav-bank-transfer',
        'khata-reports': 'nav-khata-export',
        'institution-settings': 'nav-profile',
        'backup-upload': 'nav-profile',
        'sms-settings': 'nav-profile',
        'bulk-import': 'nav-profile'
    };
    const targetId = map[tab] || 'nav-profile';
    const el = document.getElementById(targetId);
    if (el && window.getComputedStyle(el).display !== 'none') {
        el.classList.add('active');
    } else {
        const fallback = document.getElementById('nav-profile');
        if (fallback) fallback.classList.add('active');
    }
}

const SECTION_META = {
    'institution-settings': { icon: 'fa-solid fa-mosque', title: 'সেটিংস — প্রতিষ্ঠান সেটিংস', subtitle: 'মসজিদের নাম, ঠিকানা, লোগো, প্রারম্ভিক তহবিল, চাঁদার হার ও পরিচালনা কমিটি' },
    'backup-upload': { icon: 'fa-solid fa-cloud-arrow-up', title: 'সেটিংস — ডাটা ব্যাকআপ ও আপলোড', subtitle: 'JSON ব্যাকআপ/রিস্টোর, সদস্য এক্সপোর্ট, রিসাইকেল বিন, পাসওয়ার্ড ও সিস্টেম নিরাপত্তা' },
    'sms-settings': { icon: 'fa-solid fa-comment-sms', title: 'সেটিংস — এসএমএস সেটিংস', subtitle: 'Bulk SMS Dhaka গেটওয়ে কনফিগারেশন, IP হোয়াইটলিস্ট ও নোটিশ টেমপ্লেট' },
    'bulk-import': { icon: 'fa-solid fa-file-excel', title: 'সেটিংস — বাল্ক ইম্পোর্ট', subtitle: 'Excel/CSV ফাইলের মাধ্যমে একসাথে একাধিক সদস্যের তথ্য আপলোড' },
    'bank-transfer': { icon: 'fa-solid fa-right-left', title: 'ব্যাংক জমা ও উত্তোলন', subtitle: 'ক্যাশ ও ব্যাংক তহবিলের মধ্যে স্বচ্ছ অর্থ স্থানান্তর ও সাম্প্রতিক লেনদেন ইতিহাস' },
    'khata-reports': { icon: 'fa-solid fa-book-open', title: 'আদায় খাতা ও প্রিন্ট', subtitle: 'সদস্যদের বাৎসরিক A4 আদায় খাতা প্রিন্ট ও একক বিবরণী জেনারেট' }
};

function updateDesktopSectionHeader(tabKey) {
    const meta = SECTION_META[tabKey] || SECTION_META['institution-settings'];
    const iconEl = document.getElementById('dshIcon');
    const titleEl = document.getElementById('dshTitle');
    const subEl = document.getElementById('dshSubtitle');
    if (iconEl) iconEl.innerHTML = '<i class="' + meta.icon + '"></i>';
    if (titleEl) titleEl.innerText = meta.title;
    if (subEl) subEl.innerText = meta.subtitle;
}

function syncSettingsTabData(tabKey) {
    if (tabKey === 'bank-transfer') {
        if (typeof calculateFundBalances === 'function') calculateFundBalances();
        if (typeof renderBankTransferHistory === 'function') renderBankTransferHistory();
    } else if (tabKey === 'institution-settings') {
        if (typeof populateSettingsInputs === 'function') populateSettingsInputs();
        if (typeof renderAdminCommitteeEditor === 'function' && state.currentUser && (state.currentUser.role === 'admin' || state.currentUser.role === 'secretary')) {
            renderAdminCommitteeEditor();
        }
    } else if (tabKey === 'sms-settings') {
        if (typeof populateSmsGatewayInputs === 'function') populateSmsGatewayInputs();
    } else if (tabKey === 'backup-upload') {
        if (typeof renderRecycleBin === 'function') renderRecycleBin();
        if (typeof renderGlobalRecycleBin === 'function') renderGlobalRecycleBin();
    }
}

function openSettingsSection(sectionKey) {
    currentAdminSettingsTab = normalizeSettingsTabKey(sectionKey);
    switchView('profile');
    switchAdminSettingsTab(currentAdminSettingsTab);
}
window.openSettingsSection = openSettingsSection;

function switchAdminSettingsTab(tab) {
    currentAdminSettingsTab = normalizeSettingsTabKey(tab);
    const isAdmin = state.currentUser && state.currentUser.role === 'admin';
    const isHubTab = SETTINGS_HUB_TABS.includes(currentAdminSettingsTab);

    // Show the 4 Settings Hub Boxes ONLY for Admin when inside Settings (never on standalone sidebar pages!)
    const tabsBar = document.getElementById('adminSettingsTabs');
    if (tabsBar) {
        if (isAdmin && isHubTab) {
            tabsBar.style.display = 'grid';
            tabsBar.querySelectorAll('.settings-hub-box, .admin-tab-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.tab === currentAdminSettingsTab);
            });
        } else {
            tabsBar.style.display = 'none';
        }
    }

    const grid = document.getElementById('adminCardsGrid');
    if (!grid) return;
    grid.classList.remove('masonry-all');
    grid.classList.toggle('single-focus', currentAdminSettingsTab === 'sms-settings' || currentAdminSettingsTab === 'bulk-import');

    grid.querySelectorAll('[data-admin-tab]').forEach(card => {
        const allowed = card.dataset.roleAllowed === '1';
        if (!allowed) {
            card.style.display = 'none';
            return;
        }
        if (!isAdmin) {
            card.style.display = 'block';
            return;
        }
        card.style.display = (card.dataset.adminTab === currentAdminSettingsTab) ? 'block' : 'none';
    });

    syncSettingsTabData(currentAdminSettingsTab);
    if (!isAdmin && typeof renderBankTransferHistory === 'function') {
        renderBankTransferHistory();
    }
    updateDesktopSectionHeader(currentAdminSettingsTab);
    highlightSidebarForSettingsTab(currentAdminSettingsTab);
}
window.switchAdminSettingsTab = switchAdminSettingsTab;

// Render live Bank Transfer History (read-only view of TRANSFER transactions)
function renderBankTransferHistory() {
    const listEl = document.getElementById('bankTransferHistoryList');
    const countEl = document.getElementById('btHistoryCount');
    if (!listEl) return;

    const transfers = (state.transactions || [])
        .filter(t => t && t.transaction_type === 'TRANSFER')
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    if (countEl) {
        countEl.innerText = englishToBanglaNum(transfers.length.toString()) + ' টি';
    }

    if (transfers.length === 0) {
        listEl.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 24px 12px; font-size: 12.5px;"><i class="fa-solid fa-building-columns" style="font-size: 22px; opacity: 0.4; display: block; margin-bottom: 6px;"></i>এখনো কোনো ব্যাংক জমা বা উত্তোলনের লেনদেন নেই।</div>';
        return;
    }

    listEl.innerHTML = transfers.slice(0, 12).map(tx => {
        const isDeposit = String(tx.payment_mode || '').toUpperCase() === 'CASH_TO_BANK';
        const badgeCls = isDeposit ? 'bt-badge-deposit' : 'bt-badge-withdraw';
        const badgeTxt = isDeposit ? 'ব্যাংকে জমা' : 'ব্যাংক উত্তোলন';
        const iconCls = isDeposit ? 'fa-building-columns' : 'fa-money-bill-wave';
        const desc = tx.description || badgeTxt;
        const amt = formatCurrency(parseFloat(tx.amount || 0));
        return `
            <div class="bt-history-item">
                <div class="bt-hi-left">
                    <span class="bt-hi-icon ${badgeCls}"><i class="fa-solid ${iconCls}"></i></span>
                    <div class="bt-hi-text">
                        <strong>${desc}</strong>
                        <small>${formatDate(tx.date)} • ${badgeTxt}</small>
                    </div>
                </div>
                <div class="bt-hi-amt ${badgeCls}">৳ ${amt}</div>
            </div>
        `;
    }).join('');
}
window.renderBankTransferHistory = renderBankTransferHistory;

// Handle Institution Settings Form Submission
function handleSettingsSubmit(e) {
    e.preventDefault();
    if (state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন প্রতিষ্ঠানের সেটিংস পরিবর্তন করতে পারবেন!");
        return;
    }

    const newName = document.getElementById('setMosqueName').value.trim();
    const newAddress = document.getElementById('setMosqueAddress').value.trim();
    const estYear = document.getElementById('setEstYear') ? document.getElementById('setEstYear').value.trim() : '';
    const memoPrefix = document.getElementById('setMemoPrefix') ? document.getElementById('setMemoPrefix').value.trim() : '';
    const bankAccountNo = document.getElementById('setBankAccountNo').value.trim();
    const targetBank = parseFloat(document.getElementById('setInitialBankBalance').value) || 0;
    const targetCash = parseFloat(document.getElementById('setInitialCashBalance').value) || 0;
    const prevLiveBank = parseFloat(document.getElementById('setInitialBankBalance').dataset.prevLiveBank || targetBank);
    const prevLiveCash = parseFloat(document.getElementById('setInitialCashBalance').dataset.prevLiveCash || targetCash);
    const linkSync = document.getElementById('linkBankCashSync') ? document.getElementById('linkBankCashSync').checked : true;

    let finalTargetCash = targetCash;
    const bankDiff = targetBank - prevLiveBank;

    // "যদি আয় না হয়ে ব্যাংক হিসাবে অর্থ বাড়ে তাহলে সেটি হাতে নগদ থেকে কমে যাবে।"
    if (linkSync && Math.abs(bankDiff) > 0.01 && Math.abs(targetCash - prevLiveCash) < 0.01) {
        finalTargetCash = prevLiveCash - bankDiff;
    }

    // Compute net transactions
    let netTxCash = 0, netTxBank = 0;
    (state.transactions || []).forEach(tx => {
        const val = parseFloat(tx.amount || 0);
        const pm = (tx.payment_mode || tx.payment_method || 'CASH').toUpperCase();
        if (tx.transaction_type === 'INCOME') {
            if (pm === 'BANK') netTxBank += val;
            else netTxCash += val;
        } else if (tx.transaction_type === 'EXPENSE') {
            if (pm === 'BANK') netTxBank -= val;
            else netTxCash -= val;
        } else if (tx.transaction_type === 'TRANSFER') {
            if (pm === 'CASH_TO_BANK') {
                netTxCash -= val;
                netTxBank += val;
            } else if (pm === 'BANK_TO_CASH') {
                netTxCash += val;
                netTxBank -= val;
            }
        }
    });

    state.settings.mosque_name = newName;
    state.settings.mosque_address = newAddress;
    state.settings.established_year = estYear;
    state.settings.memo_prefix = memoPrefix;
    state.settings.bank_account_no = bankAccountNo;
    state.settings.initial_bank_balance = targetBank - netTxBank;
    state.settings.initial_cash_balance = finalTargetCash - netTxCash;
    
    if (uploadedLogoBase64) {
        state.settings.logo_base64 = uploadedLogoBase64;
    }

    saveState();
    applySettingsToUI();
    calculateFundBalances();
    populateSettingsInputs();
    
    document.getElementById('setMosqueLogo').value = '';
    document.getElementById('logoPreviewContainer').style.display = 'none';
    uploadedLogoBase64 = '';

    alert("প্রতিষ্ঠানের সেটিংস ও আর্থিক ব্যালেন্স সফলভাবে আপডেট করা হয়েছে।\nবর্তমান হাতে নগদ: " + formatCurrency(finalTargetCash) + "\nবর্তমান ব্যাংক ব্যালেন্স: " + formatCurrency(targetBank));
}

// Populate Settings Form inputs on view show
function populateSettingsInputs() {
    document.getElementById('setMosqueName').value = state.settings.mosque_name || '';
    document.getElementById('setMosqueAddress').value = state.settings.mosque_address || '';
    if (document.getElementById('setEstYear')) {
        document.getElementById('setEstYear').value = state.settings.established_year || state.settings.est_year || '১৯৯৬ খ্রি.';
    }
    if (document.getElementById('setMemoPrefix')) {
        document.getElementById('setMemoPrefix').value = state.settings.memo_prefix || 'পুমোপাজাম/২০২৬/';
    }
    document.getElementById('setBankAccountNo').value = state.settings.bank_account_no || '';

    // Calculate current live balances
    let liveCash = parseFloat(state.settings.initial_cash_balance || 0);
    let liveBank = parseFloat(state.settings.initial_bank_balance || 0);
    (state.transactions || []).forEach(tx => {
        const val = parseFloat(tx.amount || 0);
        const pm = (tx.payment_mode || tx.payment_method || 'CASH').toUpperCase();
        if (tx.transaction_type === 'INCOME') {
            if (pm === 'BANK') liveBank += val;
            else liveCash += val;
        } else if (tx.transaction_type === 'EXPENSE') {
            if (pm === 'BANK') liveBank -= val;
            else liveCash -= val;
        } else if (tx.transaction_type === 'TRANSFER') {
            if (pm === 'CASH_TO_BANK') {
                liveCash -= val;
                liveBank += val;
            } else if (pm === 'BANK_TO_CASH') {
                liveCash += val;
                liveBank -= val;
            }
        }
    });

    const liveCashEl = document.getElementById('settingsLiveCash');
    const liveBankEl = document.getElementById('settingsLiveBank');
    if (liveCashEl) liveCashEl.innerText = formatCurrency(liveCash);
    if (liveBankEl) liveBankEl.innerText = formatCurrency(liveBank);

    const btLiveCashEl = document.getElementById('btLiveCash');
    const btLiveBankEl = document.getElementById('btLiveBank');
    if (btLiveCashEl) btLiveCashEl.innerText = '৳ ' + formatCurrency(liveCash);
    if (btLiveBankEl) btLiveBankEl.innerText = '৳ ' + formatCurrency(liveBank);

    const bankInput = document.getElementById('setInitialBankBalance');
    const cashInput = document.getElementById('setInitialCashBalance');
    if (bankInput) {
        bankInput.value = liveBank.toFixed(2);
        bankInput.dataset.prevLiveBank = liveBank.toFixed(2);
    }
    if (cashInput) {
        cashInput.value = liveCash.toFixed(2);
        cashInput.dataset.prevLiveCash = liveCash.toFixed(2);
    }
    
    const logoPreviewContainer = document.getElementById('logoPreviewContainer');
    const logoPreviewImg = document.getElementById('logoPreviewImg');
    if (state.settings.logo_base64 && logoPreviewImg && logoPreviewContainer) {
        logoPreviewImg.src = state.settings.logo_base64;
        logoPreviewImg.style.background = '#ffffff';
        logoPreviewImg.style.objectFit = 'contain';
        logoPreviewImg.style.padding = '3px';
        logoPreviewImg.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
        logoPreviewContainer.style.display = 'block';
    } else if (logoPreviewContainer) {
        logoPreviewContainer.style.display = 'none';
    }

    // Render managing committee editor and recycle bin if admin is viewing
    if (state.currentUser.role === 'admin') {
        renderAdminCommitteeEditor();
        renderRecycleBin();
        renderGlobalRecycleBin();
        if (typeof populateSmsGatewayInputs === 'function') populateSmsGatewayInputs();
        handleRoleSelectChange(); // Load recovery phone number for currently selected role
    }
}

// Change User Password & Recovery Mobile (Admin Only)
function handleChangePassword(e) {
    e.preventDefault();
    if (state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন পাসওয়ার্ড ও মোবাইল নম্বর পরিবর্তন করতে পারবেন!");
        return;
    }

    const roleSelect = document.getElementById('changeRoleSelect').value;
    const newUsername = document.getElementById('changeRoleUsername').value.trim().toLowerCase();
    const newPass = document.getElementById('changeNewPassword').value.trim();
    const phone = document.getElementById('changeRolePhone').value.trim();

    if (!newUsername) {
        alert("ইউজার আইডি (Username) দেওয়া বাধ্যতামূলক!");
        return;
    }

    // Check duplicate username across other roles
    let duplicate = false;
    Object.keys(state.users).forEach(role => {
        if (role !== roleSelect && state.users[role].username.toLowerCase() === newUsername) {
            duplicate = true;
        }
    });
    if (duplicate) {
        alert("এই ইউজার আইডিটি অন্য কোনো রোল ব্যবহার করছে। দয়া করে ভিন্ন আইডি ব্যবহার করুন!");
        return;
    }

    if (newPass.length > 0 && newPass.length < 4) {
        alert("পাসওয়ার্ড পরিবর্তন করতে চাইলে তা ন্যূনতম ৪ অক্ষরের হতে হবে!");
        return;
    }

    if (roleSelect !== 'member' && !phone) {
        alert("রিকভারি মোবাইল নম্বর দেওয়া বাধ্যতামূলক!");
        return;
    }

    state.users[roleSelect].username = newUsername;
    if (newPass.length > 0) {
        state.users[roleSelect].password = newPass;
    }
    if (roleSelect !== 'member') {
        state.users[roleSelect].phone = phone;
    }
    saveState();

    document.getElementById('changeNewPassword').value = ''; // clear only password
    alert(`${state.users[roleSelect].name}-এর তথ্য সফলভাবে হালনাগাদ করা হয়েছে!`);
}

// Handle role dropdown change to load current recovery phone in settings
function handleRoleSelectChange() {
    const role = document.getElementById('changeRoleSelect').value;
    const user = state.users[role];
    const usernameInput = document.getElementById('changeRoleUsername');
    const phoneInput = document.getElementById('changeRolePhone');
    const phoneGroup = document.getElementById('recoveryPhoneGroup');
    
    if (user) {
        if (usernameInput) usernameInput.value = user.username || role;
        
        if (role === 'member') {
            if (phoneGroup) phoneGroup.style.display = 'none';
            if (phoneInput) {
                phoneInput.value = '';
                phoneInput.required = false;
            }
        } else {
            if (phoneGroup) phoneGroup.style.display = 'block';
            if (phoneInput) {
                phoneInput.value = user.phone || '';
                phoneInput.required = true;
            }
        }
    }
}

// Generate Realistic Mock Data
function generateDemoData() {
    const firstNames = ['আব্দুর', 'মোস্তফা', 'আলী', 'হাসান', 'শফিকুল', 'কাজী', 'হারুন', 'মোদাচ্ছের', 'সৈয়দ', 'হাফেজ', 'মাহমুদ', 'জালাল', 'কামাল', 'মফিজ', 'মো: ', 'জহির'];
    const lastNames = ['রহমান', 'ইসলাম', 'আকবর', 'মিয়া', 'শিকদার', 'জয়নাল', 'চৌধুরী', 'অমি', 'খন্দকার', 'হোসেন', 'উদ্দিন', 'আলী', 'আহমেদ', 'গাজী', 'মোল্লা', 'মুন্সী'];
    const villages = ['উত্তর পাড়া', 'দক্ষিণ পাড়া', 'মধ্য পাড়া', 'পূর্ব পাড়া', 'পশ্চিম পাড়া'];

    const mockMembers = [];
    const mockSubscriptions = [];
    const mockTransactions = [];
    const joinDate = '2026-01-01';

    // 1. Generate 55 Approved Active Members
    for (let i = 1; i <= 55; i++) {
        let memberType = 'General';
        let fee = 150;
        
        if (i > 42 && i <= 50) {
            memberType = 'Poor';
            fee = 100;
        } else if (i > 50) {
            memberType = 'Free';
            fee = 0;
        }

        const name = firstNames[Math.floor(Math.random() * firstNames.length)] + ' ' + lastNames[Math.floor(Math.random() * lastNames.length)];
        const phone = '017' + Math.floor(10000000 + Math.random() * 90000000).toString();
        const address = villages[Math.floor(Math.random() * villages.length)];
        
        const memberId = 'member-' + i;
        mockMembers.push({
            id: memberId,
            name: name,
            phone: phone,
            address: address,
            member_type: memberType,
            monthly_fee: fee,
            status: 'Active',
            join_date: joinDate
        });

        // Pre-fill subscriptions (Jan-Jun)
        for (let year = 2026; year <= 2026; year++) {
            for (let month = 1; month <= 6; month++) {
                let paid = 0;
                let status = 'Unpaid';
                let receiptNo = '';
                
                if (fee > 0) {
                    const rand = Math.random();
                    if (month <= 3) {
                        if (rand > 0.05) { paid = fee; status = 'Paid'; receiptNo = (1000 + Math.floor(Math.random() * 8000)).toString(); }
                    } else if (month === 4) {
                        if (rand > 0.15) { paid = fee; status = 'Paid'; receiptNo = (1000 + Math.floor(Math.random() * 8000)).toString(); }
                        else if (rand > 0.05) { paid = fee / 2; status = 'Partial'; receiptNo = (1000 + Math.floor(Math.random() * 8000)).toString(); }
                    } else if (month === 5) {
                        if (rand > 0.3) { paid = fee; status = 'Paid'; receiptNo = (1000 + Math.floor(Math.random() * 8000)).toString(); }
                        else if (rand > 0.1) { paid = fee / 2; status = 'Partial'; receiptNo = (1000 + Math.floor(Math.random() * 8000)).toString(); }
                    } else if (month === 6) {
                        if (rand > 0.6) { paid = fee; status = 'Paid'; receiptNo = (1000 + Math.floor(Math.random() * 8000)).toString(); }
                        else if (rand > 0.5) { paid = fee / 2; status = 'Partial'; receiptNo = (1000 + Math.floor(Math.random() * 8000)).toString(); }
                    }
                } else {
                    status = 'Free';
                    paid = 0;
                }

                if (paid > 0 || status === 'Free') {
                    mockSubscriptions.push({
                        id: `sub-${memberId}-${year}-${month}`,
                        member_id: memberId,
                        year: year,
                        month: month,
                        amount_paid: paid,
                        due_amount: fee - paid,
                        status: status,
                        last_payment_date: `2026-0${month}-15`,
                        receipt_no: receiptNo
                    });

                    if (paid > 0) {
                        mockTransactions.push({
                            id: `tx-sub-${memberId}-${year}-${month}`,
                            transaction_type: 'INCOME',
                            category: 'Subscription',
                            amount: paid,
                            payment_mode: Math.random() > 0.8 ? 'BANK' : 'CASH',
                            description: `${name} - ${BANGLA_MONTHS[month]} ২০২৬ এর চাঁদা (রশিদ নং: ${englishToBanglaNum(receiptNo)})`,
                            date: `2026-0${month}-${Math.floor(10 + Math.random() * 15)}`,
                            member_id: memberId,
                            receipt_no: receiptNo,
                            created_by: 'admin',
                            created_at: new Date().toISOString()
                        });
                    }
                }
            }
        }
    }

    // 2. Generate 5 PENDING Members
    for (let i = 56; i <= 60; i++) {
        const name = firstNames[Math.floor(Math.random() * firstNames.length)] + ' ' + lastNames[Math.floor(Math.random() * lastNames.length)];
        const phone = '018' + Math.floor(10000000 + Math.random() * 90000000).toString();
        const address = villages[Math.floor(Math.random() * villages.length)];
        
        mockMembers.push({
            id: 'member-' + i,
            name: name,
            phone: phone,
            address: address,
            member_type: 'General',
            monthly_fee: 150,
            status: 'Pending',
            join_date: '2026-06-30'
        });
    }

    // 3. General Income & Expenses
    const months = [4, 5, 6];
    months.forEach(m => {
        const fridays = m === 5 ? [1, 8, 15, 22, 29] : [3, 10, 17, 24];
        fridays.forEach((day, index) => {
            mockTransactions.push({
                id: `tx-jummah-${m}-${index}`,
                transaction_type: 'INCOME',
                category: 'Jummah',
                amount: Math.floor(4000 + Math.random() * 2500),
                payment_mode: 'CASH',
                description: `${BANGLA_MONTHS[m]} মাসের ${englishToBanglaNum((index+1).toString())} জুমার কালেকশন`,
                date: `2026-0${m}-${day < 10 ? '0' + day : day}`,
                created_by: 'cashier',
                created_at: new Date().toISOString()
            });
        });

        mockTransactions.push({
            id: `tx-don-${m}-1`,
            transaction_type: 'INCOME',
            category: 'Donation',
            amount: m === 5 ? 10000 : 5000,
            payment_mode: Math.random() > 0.5 ? 'BANK' : 'CASH',
            description: `মুহসিন সাহেবের বিশেষ দান`,
            date: `2026-0${m}-12`,
            created_by: 'cashier',
            created_at: new Date().toISOString()
        });

        mockTransactions.push({
            id: `tx-exp-imam-${m}`,
            transaction_type: 'EXPENSE',
            category: 'ImamSalary',
            amount: 12000,
            payment_mode: 'CASH',
            description: `ইবাম সাহেবের মাসিক হাদিয়া (${BANGLA_MONTHS[m]} মাস)`,
            date: `2026-0${m}-30`,
            created_by: 'cashier',
            created_at: new Date().toISOString()
        });

        mockTransactions.push({
            id: `tx-exp-mua-${m}`,
            transaction_type: 'EXPENSE',
            category: 'MuazzinSalary',
            amount: 8000,
            payment_mode: 'CASH',
            description: `মুয়াজ্জিন সাহেবের মাসিক বেতন (${BANGLA_MONTHS[m]} মাস)`,
            date: `2026-0${m}-30`,
            created_by: 'cashier',
            created_at: new Date().toISOString()
        });

        mockTransactions.push({
            id: `tx-exp-khat-${m}`,
            transaction_type: 'EXPENSE',
            category: 'KhatibSalary',
            amount: 10000,
            payment_mode: 'BANK',
            description: `জুমার খতিব সাহেবের হাদিয়া (${BANGLA_MONTHS[m]} মাস)`,
            date: `2026-0${m}-28`,
            created_by: 'cashier',
            created_at: new Date().toISOString()
        });

        mockTransactions.push({
            id: `tx-exp-elec-${m}`,
            transaction_type: 'EXPENSE',
            category: 'ElectricityBill',
            amount: Math.floor(1500 + Math.random() * 800),
            payment_mode: 'BANK',
            description: `মসজিদের বিদ্যুৎ বিল (${BANGLA_MONTHS[m]} মাস)`,
            date: `2026-0${m}-20`,
            created_by: 'cashier',
            created_at: new Date().toISOString()
        });

        if (m === 5) {
            mockTransactions.push({
                id: `tx-exp-maint-${m}`,
                transaction_type: 'EXPENSE',
                category: 'Maintenance',
                amount: 4500,
                payment_mode: 'CASH',
                description: `আইপিএস ব্যাটারি সার্ভিসিং ও ওয়ারিং মেরামত`,
                date: `2026-05-18`,
                created_by: 'cashier',
                created_at: new Date().toISOString()
            });
        }
    });

    mockTransactions.push({
        id: `tx-land-june`,
        transaction_type: 'INCOME',
        category: 'LandLease',
        amount: 15000,
        payment_mode: 'BANK',
        description: `মসজিদের দিঘির বাৎসরিক লিজের টাকা`,
        date: `2026-06-05`,
        created_by: 'cashier',
        created_at: new Date().toISOString()
    });

    state.members = mockMembers;
    state.subscriptions = mockSubscriptions;
    state.transactions = mockTransactions.sort((a,b) => new Date(b.date) - new Date(a.date));
    state.users = { ...DEFAULT_USERS };
    state.settings = { ...DEFAULT_SETTINGS };
    state.committee = [
        { id: 'comm-1', name: 'আলহাজ্ব মো: আব্দুর রহমান', designation: 'সভাপতি', category: 'Executive', phone: '01711122334', photo: '' },
        { id: 'comm-2', name: 'হাজী মোঃ রফিকুল ইসলাম', designation: 'সাধারণ সম্পাদক', category: 'Executive', phone: '01722222222', photo: '' },
        { id: 'comm-3', name: 'মো: জমির উদ্দিন', designation: 'ক্যাশিয়ার', category: 'Executive', phone: '01733333333', photo: '' },
        { id: 'comm-4', name: 'হাজী জালাল আহমেদ', designation: 'সমাজ প্রধান/সর্দার', category: 'Sardar', phone: '01819876543', photo: '' },
        { id: 'comm-5', name: 'আলহাজ্ব আমির হোসেন', designation: 'সমাজ সর্দার', category: 'Sardar', phone: '01912345678', photo: '' }
    ];
    
    saveState();
}

// Push current DB snapshot to Recycle Bin
function backupToRecycleBin() {
    const snapshot = {
        deletedAt: new Date().toISOString(),
        members: JSON.parse(JSON.stringify(state.members)),
        transactions: JSON.parse(JSON.stringify(state.transactions)),
        subscriptions: JSON.parse(JSON.stringify(state.subscriptions)),
        committee: JSON.parse(JSON.stringify(state.committee))
    };
    state.global_recycle_bin.push(snapshot);
}

// Reset App
function resetAppDemoData() {
    if (confirm("আপনি কি নিশ্চিতভাবে সব ডাটা মুছে পূর্বের ডেমো ডাটায় ফিরে যেতে চান? (এটি করতে সভাপতির পাসওয়ার্ড লাগবে)")) {
        const presPass = prompt("নিরাপত্তার জন্য সভাপতির পাসওয়ার্ডটি দিন:");
        if (presPass === state.users.president.password) {
            backupToRecycleBin();
            
            // Keep users, settings, and recycle bin
            state.members = [];
            state.transactions = [];
            state.subscriptions = [];
            state.committee = [];
            saveState(); // Saves to cloud & local
            
            generateDemoData();
            document.getElementById('demoBanner').style.display = 'flex';
            checkLoginSession();
        } else {
            alert("দুঃখিত, সভাপতির পাসওয়ার্ড সঠিক নয়! ডাটা মোছা বাতিল করা হয়েছে।");
        }
    }
}

// Clear all data
function clearAllData() {
    if (confirm("সাবধান! এটি আপনার সকল ডাটা মুছে দেবে। ডাটাগুলো ৩০ দিন রিসাইকেল বিনে জমা থাকবে। আপনি কি ডাটাবেস সম্পূর্ণ খালি করতে চান?")) {
        const presPass = prompt("নিরাপত্তার জন্য সভাপতির পাসওয়ার্ডটি দিন:");
        if (presPass === state.users.president.password) {
            backupToRecycleBin();
            
            state.members = [];
            state.transactions = [];
            state.subscriptions = [];
            state.committee = [];
            saveState();
            
            document.getElementById('demoBanner').style.display = 'none';
            refreshAppUI();
            alert("সকল তথ্য মুছে ফেলা হয়েছে এবং ৩০ দিনের জন্য রিসাইকেল বিনে জমা করা হয়েছে।");
        } else {
            alert("দুঃখিত, সভাপতির পাসওয়ার্ড সঠিক নয়! ডাটা মোছা বাতিল করা হয়েছে।");
        }
    }
}

// Global UI Refresh (safe when unauthenticated: prevents null-user crash & hides private balances before login)
function refreshAppUI() {
    if (!state.currentUser) {
        return;
    }
    updateHeaderLiveDate();
    calculateFundBalances();
    updateDashboardStats();
    renderPendingMembers();
    renderRecentTransactions();
    renderMembersList();
    loadReports();
    renderCommitteeDashboard();
    if (typeof renderRecycleBin === 'function') renderRecycleBin();
    if (typeof renderGlobalRecycleBin === 'function') renderGlobalRecycleBin();
}

// Update top header live Bengali date pill
function updateHeaderLiveDate() {
    const el = document.getElementById('headerLiveDateText');
    if (!el) return;
    try {
        el.innerText = new Date().toLocaleDateString('bn-BD', {
            weekday: 'short',
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });
    } catch (e) {
        el.innerText = new Date().toISOString().split('T')[0];
    }
}

// Toggle login password visibility (Accessibility & Usability)
function toggleLoginPassword() {
    const input = document.getElementById('loginPassword');
    const icon = document.getElementById('loginPasswordToggleIcon');
    if (!input) return;
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    if (icon) {
        icon.className = isHidden ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
    }
}
window.toggleLoginPassword = toggleLoginPassword;

// Close top active modal with Escape key (WCAG keyboard navigation)
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const activeModals = document.querySelectorAll('.modal-overlay.active');
        if (activeModals.length > 0) {
            const topModal = activeModals[activeModals.length - 1];
            topModal.classList.remove('active');
        }
    }
});

// Calculate Balances
function calculateFundBalances() {
    let totalCash = parseFloat(state.settings.initial_cash_balance || 0);
    let totalBank = parseFloat(state.settings.initial_bank_balance || 0);
    
    state.transactions.forEach(tx => {
        const val = parseFloat(tx.amount || 0);
        const pm = (tx.payment_mode || tx.payment_method || 'CASH').toUpperCase();
        if (tx.transaction_type === 'INCOME') {
            if (pm === 'BANK') totalBank += val;
            else totalCash += val;
        } else if (tx.transaction_type === 'EXPENSE') {
            if (pm === 'BANK') totalBank -= val;
            else totalCash -= val;
        } else if (tx.transaction_type === 'TRANSFER') {
            if (pm === 'CASH_TO_BANK') {
                totalCash -= val;
                totalBank += val;
            } else if (pm === 'BANK_TO_CASH') {
                totalBank -= val;
                totalCash += val;
            }
        }
    });

    const total = totalCash + totalBank;
    document.getElementById('totalBalance').innerText = formatCurrency(total);
    document.getElementById('cashBalance').innerText = formatCurrency(totalCash);
    document.getElementById('bankBalance').innerText = formatCurrency(totalBank);

    const btLiveCashEl = document.getElementById('btLiveCash');
    const btLiveBankEl = document.getElementById('btLiveBank');
    if (btLiveCashEl) btLiveCashEl.innerText = '৳ ' + formatCurrency(totalCash);
    if (btLiveBankEl) btLiveBankEl.innerText = '৳ ' + formatCurrency(totalBank);
    const dashLiveCashEl = document.getElementById('dashLiveCash');
    const dashLiveBankEl = document.getElementById('dashLiveBank');
    if (dashLiveCashEl) dashLiveCashEl.innerText = '৳ ' + formatCurrency(totalCash);
    if (dashLiveBankEl) dashLiveBankEl.innerText = '৳ ' + formatCurrency(totalBank);
    updateCashBankRatioBars(totalCash, totalBank);
}

// Update Dashboard summary stats
function updateDashboardStats() {
    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();
    
    let totalInc = 0;
    let totalExp = 0;

    state.transactions.forEach(tx => {
        const txDate = new Date(tx.date);
        const m = txDate.getMonth() + 1;
        const y = txDate.getFullYear();

        if (m === currentMonth && y === currentYear) {
            if (tx.transaction_type === 'INCOME') {
                totalInc += parseFloat(tx.amount);
            } else if (tx.transaction_type === 'EXPENSE') {
                totalExp += parseFloat(tx.amount);
            }
        }
    });

    document.getElementById('monthlyIncome').innerText = formatCurrency(totalInc);
    document.getElementById('monthlyExpense').innerText = formatCurrency(totalExp);

    const net = totalInc - totalExp;
    const netEl = document.getElementById('dashMonthlyNet');
    if (netEl) {
        netEl.innerText = (net >= 0 ? '+৳ ' : '-৳ ') + formatCurrency(Math.abs(net));
        netEl.style.color = net >= 0 ? '#0f5132' : '#c62828';
    }

    const desktopMonthEl = document.getElementById('currentMonthYearDesktop');
    if (desktopMonthEl && typeof BANGLA_MONTHS !== 'undefined') {
        desktopMonthEl.innerText = BANGLA_MONTHS[currentMonth] + ' ' + englishToBanglaNum(currentYear.toString()) + ' — লাইভ আর্থিক সারসংক্ষেপ';
    }

    // Active members & total due KPI summary
    const activeMembers = (state.members || []).filter(m => {
        if (!m) return false;
        const st = (m.status || '').toLowerCase();
        return (st === 'active' || st === 'suspended' || st === '') && !m.delete_requested && !m.is_deleted;
    });
    let totalDuesAll = 0;
    activeMembers.forEach(m => {
        if (typeof calculateMemberTotalDue === 'function') {
            totalDuesAll += calculateMemberTotalDue(m.id);
        }
    });

    const dashMemEl = document.getElementById('dashTotalMembers');
    const dashDueEl = document.getElementById('dashTotalDueSummary');
    if (dashMemEl) dashMemEl.innerText = englishToBanglaNum(activeMembers.length.toString());
    if (dashDueEl) dashDueEl.innerText = '৳ ' + formatCurrency(totalDuesAll);

    // Profile / Admin Panel executive header pills
    const pendingMems = (state.members || []).filter(m => m && (m.status === 'Pending' || (m.delete_requested && m.status !== 'Deleted'))).length;
    const pendingTxs = (state.transactions || []).filter(t => t && t.delete_requested).length;
    const pMemEl = document.getElementById('profStatMembers');
    const pTxEl = document.getElementById('profStatTxs');
    const pPenEl = document.getElementById('profStatPending');
    if (pMemEl) pMemEl.innerText = englishToBanglaNum(activeMembers.length.toString());
    if (pTxEl) pTxEl.innerText = englishToBanglaNum((state.transactions || []).length.toString());
    if (pPenEl) pPenEl.innerText = englishToBanglaNum((pendingMems + pendingTxs).toString());
    const tMemEl = document.getElementById('tabStatMembers');
    const tTxEl = document.getElementById('tabStatTxs');
    const tPenEl = document.getElementById('tabStatPending');
    if (tMemEl) tMemEl.innerText = englishToBanglaNum(activeMembers.length.toString());
    if (tTxEl) tTxEl.innerText = englishToBanglaNum((state.transactions || []).length.toString());
    if (tPenEl) tPenEl.innerText = englishToBanglaNum((pendingMems + pendingTxs).toString());
    const dMemEl = document.getElementById('dshStatMembers');
    const dTxEl = document.getElementById('dshStatTxs');
    if (dMemEl) dMemEl.innerText = englishToBanglaNum(activeMembers.length.toString());
    if (dTxEl) dTxEl.innerText = englishToBanglaNum((state.transactions || []).length.toString());
    updateIncExpRatioBars(totalInc, totalExp);
    renderBankTransferHistory();
}

// Update Dashboard Analytics Ratio Bars (CSS-only visual summaries)
function updateIncExpRatioBars(inc, exp) {
    const safeInc = Math.max(0, parseFloat(inc || 0));
    const safeExp = Math.max(0, parseFloat(exp || 0));
    const total = safeInc + safeExp;
    const incPct = total > 0 ? Math.round((safeInc / total) * 100) : 0;
    const expPct = total > 0 ? (100 - incPct) : 0;

    const barI = document.getElementById('analyticsIncBar');
    const barE = document.getElementById('analyticsExpBar');
    const lbl = document.getElementById('analyticsIncExpLabel');
    const amtI = document.getElementById('analyticsIncAmt');
    const amtE = document.getElementById('analyticsExpAmt');
    if (barI) barI.style.width = (total > 0 ? incPct : 50) + '%';
    if (barE) barE.style.width = (total > 0 ? expPct : 50) + '%';
    if (lbl) lbl.innerText = 'আয় ' + englishToBanglaNum(incPct.toString()) + '% • ব্যয় ' + englishToBanglaNum(expPct.toString()) + '%';
    if (amtI) amtI.innerText = '৳ ' + formatCurrency(safeInc);
    if (amtE) amtE.innerText = '৳ ' + formatCurrency(safeExp);
}

function updateCashBankRatioBars(cash, bank) {
    const safeCash = Math.max(0, parseFloat(cash || 0));
    const safeBank = Math.max(0, parseFloat(bank || 0));
    const total = safeCash + safeBank;
    const cashPct = total > 0 ? Math.round((safeCash / total) * 100) : 0;
    const bankPct = total > 0 ? (100 - cashPct) : 0;

    const barC = document.getElementById('analyticsCashBar');
    const barB = document.getElementById('analyticsBankBar');
    const lbl = document.getElementById('analyticsCashBankLabel');
    const amtC = document.getElementById('analyticsCashAmt');
    const amtB = document.getElementById('analyticsBankAmt');
    if (barC) barC.style.width = (total > 0 ? cashPct : 50) + '%';
    if (barB) barB.style.width = (total > 0 ? bankPct : 50) + '%';
    if (lbl) lbl.innerText = 'নগদ ' + englishToBanglaNum(cashPct.toString()) + '% • ব্যাংক ' + englishToBanglaNum(bankPct.toString()) + '%';
    if (amtC) amtC.innerText = (cash < 0 ? '-৳ ' : '৳ ') + formatCurrency(Math.abs(parseFloat(cash || 0)));
    if (amtB) amtB.innerText = '৳ ' + formatCurrency(parseFloat(bank || 0));
}

// Switch Views
function switchView(viewId) {
    if (!state.currentUser) return;

    const role = state.currentUser.role;
    if (viewId === 'add-transaction' && role !== 'cashier' && role !== 'admin') {
        alert("শুধুমাত্র ক্যাশিয়ার ও এডমিন লেনদেন এন্ট্রি করতে পারবেন!");
        return;
    }
    if (role === 'member' && viewId === 'profile') {
        alert("আপনার এই তথ্য দেখার অনুমতি নেই!");
        return;
    }

    // Toggle header visibility: only visible on Home (dashboard) tab
    const header = document.querySelector('.app-header');
    if (header) {
        if (viewId === 'dashboard') {
            header.style.display = 'block';
        } else {
            header.style.display = 'none';
        }
    }

    const views = document.querySelectorAll('.app-view');
    views.forEach(v => v.classList.remove('active'));

    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => item.classList.remove('active'));

    const targetView = document.getElementById(`${viewId}-view`);
    if (targetView) targetView.classList.add('active');

    const targetNav = document.getElementById(`nav-${viewId}`);
    if (targetNav) targetNav.classList.add('active');

    state.currentView = viewId;
    
    if (viewId === 'dashboard') {
        refreshAppUI();
    } else if (viewId === 'members') {
        renderMembersList();
    } else if (viewId === 'committee') {
        renderCommitteeView();
    } else if (viewId === 'reports') {
        loadReports();
    } else if (viewId === 'profile') {
        populateSettingsInputs();
        if (state.currentUser && state.currentUser.role === 'admin' && typeof switchAdminSettingsTab === 'function') {
            switchAdminSettingsTab(currentAdminSettingsTab || 'institution-settings');
        }
    }

    document.getElementById('appContent').scrollTop = 0;
}

// Render Recent Transactions
function renderRecentTransactions() {
    const container = document.getElementById('recentTransactionsList');
    if (!container) return;
    container.innerHTML = '';
    
    const recents = state.transactions.slice(0, 8);
    if (recents.length === 0) {
        container.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:20px;">কোনো লেনদেনের রেকর্ড পাওয়া যায়নি।</div>';
        return;
    }

    const isAdmin = state.currentUser && state.currentUser.role === 'admin';
    const isCashier = state.currentUser && state.currentUser.role === 'cashier';

    recents.forEach(tx => {
        const item = document.createElement('div');
        item.className = 'transaction-item';
        
        let icon = 'fa-receipt';
        if (tx.category === 'Subscription') icon = 'fa-users';
        else if (tx.category === 'Jummah') icon = 'fa-mosque';
        else if (tx.category === 'Donation') icon = 'fa-hand-holding-heart';
        else if (tx.category === 'ImamSalary' || tx.category === 'MuazzinSalary' || tx.category === 'KhatibSalary') icon = 'fa-user-tie';
        else if (tx.category === 'ElectricityBill') icon = 'fa-bolt';
        else if (tx.category === 'Maintenance') icon = 'fa-hammer';
        else if (tx.category === 'LandLease') icon = 'fa-mountain';
        else if (tx.transaction_type === 'TRANSFER') icon = 'fa-arrow-right-arrow-left';

        const isInc = tx.transaction_type === 'INCOME';
        const isTransfer = tx.transaction_type === 'TRANSFER';

        let amtClass = isInc ? 'inc' : 'exp';
        let amtSign = isInc ? '+' : '-';
        if (isTransfer) {
            amtClass = 'transfer';
            amtSign = '⇄';
        }

        let modeText = 'ক্যাশ';
        if (tx.payment_mode === 'BANK') modeText = 'ব্যাংক';
        else if (tx.payment_mode === 'CASH_TO_BANK') modeText = 'ক্যাশ ➔ ব্যাংক';
        else if (tx.payment_mode === 'BANK_TO_CASH') modeText = 'ব্যাংক ➔ ক্যাশ';

        const pendingDelBadge = tx.delete_requested
            ? `<span style="display:inline-block; font-size:9.5px; background:#fff3cd; color:#856404; border:1px solid #ffeeba; padding:1px 6px; border-radius:10px; margin-left:4px; font-weight:600;">এডমিন অনুমোদনের অপেক্ষায়</span>`
            : '';

        let deleteBtnHtml = '';
        if (isAdmin) {
            deleteBtnHtml = `
            <button type="button" onclick="deleteTransaction('${tx.id}', event)" title="লেনদেন মুছুন (এডমিন)" style="background: #ffebee; color: #c62828; border: 1px solid #ffcdd2; border-radius: 6px; padding: 5px 9px; cursor: pointer; font-size: 11px; margin-left: 6px; transition: all .2s;">
                <i class="fa-solid fa-trash-can"></i>
            </button>`;
        } else if (isCashier && !tx.delete_requested) {
            deleteBtnHtml = `
            <button type="button" onclick="deleteTransaction('${tx.id}', event)" title="ডিলিট অনুমোদন আবেদন করুন" style="background: #fff8e1; color: #e65100; border: 1px solid #ffe0b2; border-radius: 6px; padding: 5px 8px; cursor: pointer; font-size: 10.5px; margin-left: 6px; transition: all .2s;">
                <i class="fa-solid fa-trash-can-arrow-up"></i>
            </button>`;
        }

        item.innerHTML = `
            <div class="tx-left" style="gap: 10px;">
                <div class="tx-category-icon" style="width: 34px; height: 34px; font-size: 13px;">
                    <i class="fa-solid ${icon}"></i>
                </div>
                <div class="tx-details">
                    <h5 style="font-size: 13px; margin-bottom: 2px;">${tx.description || CATEGORIES_BN[tx.category] || tx.category} ${pendingDelBadge}</h5>
                    <p style="font-size: 11px;">${formatDate(tx.date)} ${tx.receipt_no ? `| রশিদ: ${englishToBanglaNum(tx.receipt_no)}` : ''}</p>
                </div>
            </div>
            <div class="tx-right" style="display: flex; align-items: center; justify-content: flex-end; gap: 8px;">
                <div style="text-align: right;">
                    <div class="tx-amount ${amtClass}">
                        ${amtSign}৳ ${englishToBanglaNum(parseFloat(tx.amount || 0).toFixed(2))}
                    </div>
                    <span class="tx-mode">${modeText}</span>
                </div>
                ${deleteBtnHtml}
            </div>
        `;
        container.appendChild(item);
    });
}

// Internal Admin-only executor for removing a transaction with full accounting rollback & recycle bin backup
function executeTransactionDeletion(txId, skipConfirm = false) {
    if (!state.currentUser || state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন লেনদেন ডিলিট অনুমোদন বা মুছে ফেলতে পারবেন!");
        return false;
    }

    const txIndex = state.transactions.findIndex(t => t && t.id === txId);
    if (txIndex === -1) {
        alert("লেনদেনটি খুঁজে পাওয়া যায়নি!");
        return false;
    }

    const tx = state.transactions[txIndex];
    const desc = tx.description || CATEGORIES_BN[tx.category] || tx.category || 'লেনদেন';
    const typeLabel = tx.transaction_type === 'INCOME' ? 'আয় (+)' : (tx.transaction_type === 'EXPENSE' ? 'ব্যয় (-)' : 'ব্যাংক স্থানান্তর (⇄)');
    const amountStr = englishToBanglaNum(parseFloat(tx.amount || 0).toFixed(2));

    if (!skipConfirm) {
        const confirmMsg = `আপনি কি নিশ্চিত যে এই লেনদেনটি ডিলিট করতে চান?\n\n• বিবরণ: ${desc}\n• তারিখ: ${tx.date}\n• ধরন: ${typeLabel}\n• পরিমাণ: ৳ ${amountStr}\n\nডিলিট করলে ক্যাশ ও ব্যাংক ব্যালেন্স স্বয়ংক্রিয়ভাবে সমন্বয় হবে।`;
        if (!confirm(confirmMsg)) {
            return false;
        }
    }

    // Safety backup to global recycle bin (full restorable snapshot with standard deletedAt field)
    if (!state.global_recycle_bin) state.global_recycle_bin = [];
    state.global_recycle_bin.unshift({
        type: 'TRANSACTION',
        label: desc,
        data: { ...tx },
        deletedAt: new Date().toISOString(),
        deleted_by: state.currentUser.name || state.currentUser.role,
        members: JSON.parse(JSON.stringify(state.members || [])),
        transactions: JSON.parse(JSON.stringify(state.transactions || [])),
        subscriptions: JSON.parse(JSON.stringify(state.subscriptions || [])),
        committee: JSON.parse(JSON.stringify(state.committee || []))
    });

    // If subscription payment with member_id: rollback monthly subs, advance balance, and opening_arrears accurately
    if (tx.member_id && tx.transaction_type === 'INCOME' && tx.category === 'Subscription') {
        const member = state.members.find(m => m && m.id === tx.member_id);
        const fee = member ? parseFloat(member.monthly_fee || 0) : 0;
        let rolledBackFromSubs = 0;

        if (tx.receipt_no) {
            state.subscriptions.forEach(s => {
                if (s && s.member_id === tx.member_id && String(s.receipt_no) === String(tx.receipt_no)) {
                    rolledBackFromSubs += parseFloat(s.amount_paid || 0);
                    s.status = 'Unpaid';
                    s.amount_paid = 0;
                    s.due_amount = fee;
                    s.receipt_no = '';
                    delete s.payment_date;
                    delete s.last_payment_date;
                }
            });
        }

        // Rollback any leftover amount that went to advance_balance or paid off opening_arrears
        let leftover = parseFloat((parseFloat(tx.amount || 0) - rolledBackFromSubs).toFixed(2));
        if (member && leftover > 0.01) {
            const currentAdv = getMemberAdvanceBalance(member.id);
            if (currentAdv > 0) {
                const deductAdv = Math.min(currentAdv, leftover);
                setMemberTotalAdvance(member, parseFloat((currentAdv - deductAdv).toFixed(2)));
                leftover = parseFloat((leftover - deductAdv).toFixed(2));
            }
            if (leftover > 0.01) {
                member.opening_arrears = parseFloat((parseFloat(member.opening_arrears || 0) + leftover).toFixed(2));
            }
        }
    }

    // Remove transaction and explicitly authorize deletion in cloud sync
    state.transactions.splice(txIndex, 1);

    saveState({ allowDeletion: true });
    refreshAppUI();

    const modal = document.getElementById('all-transactions-modal');
    if (modal && modal.classList.contains('active')) {
        renderAllTransactionsModalList();
    }

    alert(`"${desc}" (৳ ${amountStr}) লেনদেনটি এডমিন অনুমোদনে সফলভাবে মুছে ফেলা হয়েছে।`);
    return true;
}

// Delete Transaction: Admin deletes directly; Cashier submits a deletion request for Admin approval
function deleteTransaction(txId, event) {
    if (event) event.stopPropagation();

    if (!state.currentUser || (state.currentUser.role !== 'admin' && state.currentUser.role !== 'cashier')) {
        alert("শুধুমাত্র এডমিন লেনদেন ডিলিট করতে পারবেন (ক্যাশিয়ার ডিলিট আবেদন পাঠাতে পারবেন)!");
        return;
    }

    const tx = state.transactions.find(t => t && t.id === txId);
    if (!tx) {
        alert("লেনদেনটি খুঁজে পাওয়া যায়নি!");
        return;
    }

    // Admin can delete directly
    if (state.currentUser.role === 'admin') {
        executeTransactionDeletion(txId, false);
        return;
    }

    // Non-admin (Cashier): Must request Admin approval — NEVER deletes directly!
    if (tx.delete_requested) {
        alert("এই লেনদেনটি মুছে ফেলার আবেদন ইতিমধ্যেই এডমিনের অনুমোদনের জন্য পাঠানো হয়েছে।");
        return;
    }

    const desc = tx.description || CATEGORIES_BN[tx.category] || tx.category || 'লেনদেন';
    const amountStr = englishToBanglaNum(parseFloat(tx.amount || 0).toFixed(2));
    const reason = prompt(`লেনদেনটি মুছতে এডমিনের অনুমোদন প্রয়োজন।\n\n• বিবরণ: ${desc}\n• পরিমাণ: ৳ ${amountStr}\n\nমুছে ফেলার কারণ লিখুন:`, "ভুল এন্ট্রি");
    if (reason === null) return; // User cancelled

    tx.delete_requested = true;
    tx.delete_reason = (reason || 'ভুল এন্ট্রি').trim();
    tx.delete_requested_by = state.currentUser.name || state.currentUser.role;
    tx.delete_requested_at = new Date().toISOString();

    saveState();
    refreshAppUI();

    const modal = document.getElementById('all-transactions-modal');
    if (modal && modal.classList.contains('active')) {
        renderAllTransactionsModalList();
    }

    alert(`"${desc}" (৳ ${amountStr}) লেনদেনটি ডিলিট করার আবেদন এডমিন প্যানেলে পাঠানো হয়েছে। এডমিন অনুমোদন না দেওয়া পর্যন্ত এটি মুছবে না।`);
}

// Admin Only: Approve pending transaction deletion request
function approveTransactionDeletion(txId) {
    if (!state.currentUser || state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন লেনদেন ডিলিট আবেদন অনুমোদন করতে পারবেন!");
        return;
    }
    executeTransactionDeletion(txId, false);
}
window.approveTransactionDeletion = approveTransactionDeletion;

// Admin Only: Reject pending transaction deletion request
function rejectTransactionDeletion(txId) {
    if (!state.currentUser || state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন লেনদেন ডিলিট আবেদন বাতিল করতে পারবেন!");
        return;
    }
    const tx = state.transactions.find(t => t && t.id === txId);
    if (!tx) return;

    delete tx.delete_requested;
    delete tx.delete_reason;
    delete tx.delete_requested_by;
    delete tx.delete_requested_at;

    saveState();
    refreshAppUI();
    alert("লেনদেন ডিলিট আবেদনটি বাতিল করা হয়েছে। লেনদেনটি সুরক্ষিত থাকবে।");
}
window.rejectTransactionDeletion = rejectTransactionDeletion;

// ── All Transactions Modal & Manager ──
function openAllTransactionsModal() {
    openModal('all-transactions-modal');
    renderAllTransactionsModalList();
}

function filterAllTransactionsList() {
    renderAllTransactionsModalList();
}

function renderAllTransactionsModalList() {
    const listContainer = document.getElementById('allTxModalList');
    const countEl = document.getElementById('allTxModalCount');
    const searchVal = (document.getElementById('allTxSearchInput')?.value || '').toLowerCase().trim();
    const typeFilter = document.getElementById('allTxTypeFilter')?.value || 'ALL';

    if (!listContainer) return;
    listContainer.innerHTML = '';

    const isAdmin = state.currentUser && state.currentUser.role === 'admin';
    const isCashier = state.currentUser && state.currentUser.role === 'cashier';

    let filtered = state.transactions.filter(tx => {
        if (typeFilter !== 'ALL' && tx.transaction_type !== typeFilter) return false;
        if (searchVal) {
            const desc = (tx.description || '').toLowerCase();
            const cat = (CATEGORIES_BN[tx.category] || tx.category || '').toLowerCase();
            const date = (tx.date || '').toLowerCase();
            const amt = (tx.amount || '').toString();
            const receipt = (tx.receipt_no || '').toString();
            if (!desc.includes(searchVal) && !cat.includes(searchVal) && !date.includes(searchVal) && !amt.includes(searchVal) && !receipt.includes(searchVal)) {
                return false;
            }
        }
        return true;
    });

    if (countEl) countEl.innerText = englishToBanglaNum(filtered.length.toString());

    if (filtered.length === 0) {
        listContainer.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 25px; font-size: 13px;">কোনো লেনদেন পাওয়া যায়নি।</div>';
        return;
    }

    filtered.forEach(tx => {
        const item = document.createElement('div');
        item.className = 'transaction-item';
        item.style.marginBottom = '8px';
        item.style.padding = '10px 12px';

        let icon = 'fa-receipt';
        if (tx.category === 'Subscription') icon = 'fa-users';
        else if (tx.category === 'Jummah') icon = 'fa-mosque';
        else if (tx.category === 'Donation') icon = 'fa-hand-holding-heart';
        else if (tx.category === 'ImamSalary' || tx.category === 'MuazzinSalary' || tx.category === 'KhatibSalary') icon = 'fa-user-tie';
        else if (tx.category === 'ElectricityBill') icon = 'fa-bolt';
        else if (tx.category === 'Maintenance') icon = 'fa-hammer';
        else if (tx.category === 'LandLease') icon = 'fa-mountain';
        else if (tx.transaction_type === 'TRANSFER') icon = 'fa-arrow-right-arrow-left';

        const isInc = tx.transaction_type === 'INCOME';
        const isTransfer = tx.transaction_type === 'TRANSFER';

        let amtClass = isInc ? 'inc' : 'exp';
        let amtSign = isInc ? '+' : '-';
        if (isTransfer) {
            amtClass = 'transfer';
            amtSign = '⇄';
        }

        let modeText = 'ক্যাশ';
        if (tx.payment_mode === 'BANK') modeText = 'ব্যাংক';
        else if (tx.payment_mode === 'CASH_TO_BANK') modeText = 'ক্যাশ ➔ ব্যাংক';
        else if (tx.payment_mode === 'BANK_TO_CASH') modeText = 'ব্যাংক ➔ ক্যাশ';

        const pendingDelBadge = tx.delete_requested
            ? `<span style="display:inline-block; font-size:9.5px; background:#fff3cd; color:#856404; border:1px solid #ffeeba; padding:1px 6px; border-radius:10px; margin-left:4px; font-weight:600;">এডমিন অনুমোদনের অপেক্ষায়</span>`
            : '';

        let deleteBtnHtml = '';
        if (isAdmin) {
            deleteBtnHtml = `
            <button type="button" onclick="deleteTransaction('${tx.id}', event)" title="লেনদেন মুছুন (এডমিন)" style="background: #ffebee; color: #c62828; border: 1px solid #ffcdd2; border-radius: 6px; padding: 5px 9px; cursor: pointer; font-size: 11px; margin-left: 6px; transition: all .2s;">
                <i class="fa-solid fa-trash-can"></i>
            </button>`;
        } else if (isCashier && !tx.delete_requested) {
            deleteBtnHtml = `
            <button type="button" onclick="deleteTransaction('${tx.id}', event)" title="ডিলিট অনুমোদন আবেদন করুন" style="background: #fff8e1; color: #e65100; border: 1px solid #ffe0b2; border-radius: 6px; padding: 5px 8px; cursor: pointer; font-size: 10.5px; margin-left: 6px; transition: all .2s;">
                <i class="fa-solid fa-trash-can-arrow-up"></i>
            </button>`;
        }

        item.innerHTML = `
            <div class="tx-left" style="gap: 10px;">
                <div class="tx-category-icon" style="width: 32px; height: 32px; font-size: 13px;">
                    <i class="fa-solid ${icon}"></i>
                </div>
                <div class="tx-details">
                    <h5 style="font-size: 12.5px; margin-bottom: 2px;">${tx.description || CATEGORIES_BN[tx.category] || tx.category} ${pendingDelBadge}</h5>
                    <p style="font-size: 11px;">${formatDate(tx.date)} ${tx.receipt_no ? `| রশিদ: ${englishToBanglaNum(tx.receipt_no)}` : ''}</p>
                </div>
            </div>
            <div class="tx-right" style="display: flex; align-items: center; justify-content: flex-end; gap: 8px;">
                <div style="text-align: right;">
                    <div class="tx-amount ${amtClass}" style="font-size: 13px;">
                        ${amtSign}৳ ${englishToBanglaNum(parseFloat(tx.amount || 0).toFixed(2))}
                    </div>
                    <span class="tx-mode">${modeText}</span>
                </div>
                ${deleteBtnHtml}
            </div>
        `;
        listContainer.appendChild(item);
    });
}


// ADMIN ONLY: Render Pending Members
function renderPendingMembers() {
    const container = document.getElementById('pendingMembersList');
    const section = document.getElementById('pendingMembersSection');
    
    if (!section) return;
    if (!state.currentUser || state.currentUser.role !== 'admin') {
        section.style.display = 'none';
        return;
    }

    const pendings = state.members.filter(m => m && m.status === 'Pending');
    const deleteRequests = state.members.filter(m => m && m.delete_requested === true && m.status !== 'Deleted');
    const txDeleteRequests = (state.transactions || []).filter(t => t && t.delete_requested === true);
    const totalCount = pendings.length + deleteRequests.length + txDeleteRequests.length;
    
    document.getElementById('pendingCount').innerText = englishToBanglaNum(totalCount.toString());

    if (totalCount === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';
    container.innerHTML = '';

    // Render Pending approvals
    pendings.forEach(m => {
        const card = document.createElement('div');
        card.className = 'pending-card';
        card.innerHTML = `
            <div class="pending-details">
                <h5>${m.name} <span style="font-size: 9px; background: rgba(209, 231, 221, 0.72); color: var(--primary-dark); padding: 2px 6px; border-radius: 12px; margin-left: 5px;">নতুন আবেদন</span></h5>
                <p><i class="fa-solid fa-location-dot"></i> ${m.address} | <i class="fa-solid fa-phone"></i> ${englishToBanglaNum(m.phone)}</p>
            </div>
            <div class="pending-actions">
                <button class="btn btn-primary btn-small" onclick="approveMember('${m.id}')">অনুমোদন</button>
                <button class="btn btn-secondary btn-small" style="background-color: var(--danger-light); color: var(--danger-color);" onclick="rejectMember('${m.id}')">বাতিল</button>
            </div>
        `;
        container.appendChild(card);
    });

    // Render Deletion requests
    deleteRequests.forEach(m => {
        const card = document.createElement('div');
        card.className = 'pending-card';
        card.style.borderLeft = '4px solid var(--danger-color)';
        card.innerHTML = `
            <div class="pending-details">
                <h5>${m.name} <span style="font-size: 9px; background: #f8d7da; color: #721c24; padding: 2px 6px; border-radius: 12px; margin-left: 5px;">বাতিল আবেদন</span></h5>
                <p><i class="fa-solid fa-location-dot"></i> ${m.address} | <i class="fa-solid fa-phone"></i> ${englishToBanglaNum(m.phone)}</p>
            </div>
            <div class="pending-actions">
                <button class="btn btn-primary btn-small" style="background-color: var(--danger-color); border-color: var(--danger-color);" onclick="approveDeletionRequest('${m.id}')">অনুমোদন</button>
                <button class="btn btn-secondary btn-small" onclick="rejectDeletionRequest('${m.id}')">বাতিল</button>
            </div>
        `;
        container.appendChild(card);
    });

    // Render Transaction Deletion Requests (Admin approval required)
    txDeleteRequests.forEach(tx => {
        const desc = tx.description || CATEGORIES_BN[tx.category] || tx.category || 'লেনদেন';
        const amtStr = englishToBanglaNum(parseFloat(tx.amount || 0).toFixed(2));
        const card = document.createElement('div');
        card.className = 'pending-card';
        card.style.borderLeft = '4px solid #e65100';
        card.innerHTML = `
            <div class="pending-details">
                <h5>${desc} <span style="font-size: 9px; background: #ffe0b2; color: #bf360c; padding: 2px 6px; border-radius: 12px; margin-left: 5px;">লেনদেন ডিলিট আবেদন</span></h5>
                <p><strong>৳ ${amtStr}</strong> | তারিখ: ${formatDate(tx.date)} | আবেদনকারী: ${tx.delete_requested_by || 'ক্যাশিয়ার'}</p>
                <p style="font-size: 10.5px; color: #b71c1c;">কারণ: ${tx.delete_reason || 'উল্লেখ নেই'}</p>
            </div>
            <div class="pending-actions">
                <button class="btn btn-primary btn-small" style="background-color: var(--danger-color); border-color: var(--danger-color);" onclick="approveTransactionDeletion('${tx.id}')">অনুমোদন</button>
                <button class="btn btn-secondary btn-small" onclick="rejectTransactionDeletion('${tx.id}')">বাতিল</button>
            </div>
        `;
        container.appendChild(card);
    });
}

// Approve pending member
function approveMember(id) {
    const member = state.members.find(m => m.id === id);
    if (!member) return;

    member.status = 'Active';

    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();

    state.subscriptions.push({
        id: `sub-${member.id}-${currentYear}-${currentMonth}`,
        member_id: member.id,
        year: currentYear,
        month: currentMonth,
        amount_paid: 0,
        due_amount: member.monthly_fee,
        status: member.member_type === 'Free' ? 'Free' : 'Unpaid',
        last_payment_date: ''
    });

    saveState();
    refreshAppUI();
    alert(`${member.name}-এর আবেদন অনুমোদন করা হয়েছে।`);
}

// Reject pending member
function rejectMember(id) {
    if (!state.currentUser || state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন আবেদন বাতিল করতে পারবেন!");
        return;
    }
    if (confirm("আপনি কি নিশ্চিতভাবে এই আবেদনটি বাতিল ও মুছে ফেলতে চান?")) {
        state.members = state.members.filter(m => m.id !== id);
        saveState({ allowDeletion: true });
        refreshAppUI();
        alert("আবেদনটি সফলভাবে বাতিল করা হয়েছে।");
    }
}

// Render Members List
function renderMembersList() {
    const container = document.getElementById('membersList');
    if (!container) return;
    container.innerHTML = '';

    const searchVal = document.getElementById('memberSearchInput').value.toLowerCase();
    
    let totalGeneral = 0;
    let totalPoor = 0;
    let totalFree = 0;
    let totalDueCount = 0;

    const approvedActiveMembers = state.members.filter(m => {
        if (!m) return false;
        const st = (m.status || '').toLowerCase();
        return (st === 'active' || st === 'suspended' || st === '') && !m.delete_requested && !m.is_deleted;
    });

    const filteredMembers = approvedActiveMembers.filter(m => {
        if (m.member_type === 'General') totalGeneral++;
        else if (m.member_type === 'Poor') totalPoor++;
        else if (m.member_type === 'Free') totalFree++;

        const memberDue = calculateMemberTotalDue(m.id);
        if (memberDue > 0) totalDueCount++;

        const realIndex = state.members.findIndex(member => member.id === m.id) + 1;
        const displayNum = String(realIndex).padStart(2, '0');
        const displayNumBN = englishToBanglaNum(displayNum);
        
        const matchesSearch = m.name.toLowerCase().includes(searchVal) || 
                              (m.phone && m.phone.includes(searchVal)) ||
                              displayNum.includes(searchVal) ||
                              displayNumBN.includes(searchVal) ||
                              m.id.includes(searchVal);
                              
        if (!matchesSearch) return false;

        if (state.memberFilter === 'due') return memberDue > 0;
        if (state.memberFilter !== 'all' && m.member_type !== state.memberFilter) return false;

        return true;
    });

    if (document.getElementById('countAll')) document.getElementById('countAll').innerText = englishToBanglaNum(approvedActiveMembers.length.toString());
    if (document.getElementById('countDue')) document.getElementById('countDue').innerText = englishToBanglaNum(totalDueCount.toString());
    if (document.getElementById('countGeneral')) document.getElementById('countGeneral').innerText = englishToBanglaNum(totalGeneral.toString());
    if (document.getElementById('countPoor')) document.getElementById('countPoor').innerText = englishToBanglaNum(totalPoor.toString());
    if (document.getElementById('countFree')) document.getElementById('countFree').innerText = englishToBanglaNum(totalFree.toString());

    // Calculate total outstanding dues of all active members
    let totalDuesSum = 0;
    approvedActiveMembers.forEach(m => {
        totalDuesSum += calculateMemberTotalDue(m.id);
    });
    const outstandingDuesText = document.getElementById('totalOutstandingDues');
    if (outstandingDuesText) {
        outstandingDuesText.innerText = `৳ ${englishToBanglaNum(totalDuesSum.toString())}`;
    }

    if (filteredMembers.length === 0) {
        container.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:20px;">কোনো সদস্যের রেকর্ড মেলেনি।</div>';
        return;
    }

    filteredMembers.forEach(m => {
        const item = document.createElement('div');
        item.className = 'member-card';
        
        item.onclick = () => openMemberDetails(m.id);

        const realIndex = state.members.findIndex(member => member.id === m.id) + 1;
        const displayNum = String(realIndex).padStart(2, '0');
        const displayNumBN = englishToBanglaNum(displayNum);

        const firstChar = (m.name || 'স').trim().charAt(0);
        const dueAmount = calculateMemberTotalDue(m.id);
        const advanceAmount = getMemberAdvanceBalance(m.id);
        const hasDue = dueAmount > 0;

        let badgeClass = 'general';
        let badgeLabel = 'সাধারণ';
        if (m.member_type === 'Poor') { badgeClass = 'poor'; badgeLabel = 'দরিদ্র'; }
        else if (m.member_type === 'Free') { badgeClass = 'free'; badgeLabel = 'ফ্রি'; }

        let dueDisplay = '';
        if (advanceAmount > 0) {
            dueDisplay = `
                <div class="due-label" style="color: var(--success-color);">অগ্রিম জমা</div>
                <div class="due-val success" style="color: var(--success-color); font-weight: bold;">
                    ৳ ${englishToBanglaNum(advanceAmount.toFixed(2))}
                </div>
            `;
        } else {
            dueDisplay = `
                <div class="due-label">বকেয়া পরিমাণ</div>
                <div class="due-val ${hasDue ? 'danger' : 'success'}">
                    ${hasDue ? '৳ ' + englishToBanglaNum(dueAmount.toString()) : 'পরিশোধিত'}
                </div>
            `;
        }

        item.innerHTML = `
            <div class="member-info">
                <div class="member-avatar" style="font-size: 14px; font-weight: bold; background-color: var(--primary-light); color: var(--primary-dark); border: 2.5px solid var(--primary-color); display: flex; align-items: center; justify-content: center;">${displayNum}</div>
                <div>
                    <div class="member-name" style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <strong class="member-name-link" style="color: var(--text-main); font-size: 15px; cursor: pointer;" onclick="event.stopPropagation(); showMemberStatement('${m.id}')">${m.name}</strong>
                        <a href="tel:${(m.phone || '').replace(/[^0-9]/g, '')}" class="quick-call-icon-btn" onclick="event.stopPropagation()" title="কল করুন" style="display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 50%; background-color: #e8f5e9; border: 1px solid #81c784; text-decoration: none; transition: transform 0.15s ease;">
                            <i class="fa-solid fa-phone-flip" style="color: #2e7d32; font-size: 11px;"></i>
                        </a>
                        ${advanceAmount > 0 ? `<span style="font-size: 10px; background-color: var(--success-color); color: white; padding: 2px 6px; border-radius: 10px; font-weight: normal;">অগ্রিম: ৳ ${englishToBanglaNum(advanceAmount.toFixed(0))}</span>` : ''}
                    </div>
                    <div style="margin-top: 4px;">
                        <span class="member-type-badge ${badgeClass}">${badgeLabel} - ৳ ${englishToBanglaNum(m.monthly_fee.toString())}</span>
                        ${m.status === 'Suspended' ? '<span class="member-type-badge" style="background-color: #fd7e14; color: #fff; margin-left: 4px;">স্থগিত</span>' : ''}
                    </div>
                </div>
            </div>
            <div class="member-due-status">
                ${dueDisplay}
            </div>
        `;
        container.appendChild(item);
    });
}

function filterMembers() {
    renderMembersList();
}

function setMemberFilter(filter, el) {
    state.memberFilter = filter;
    const chips = el.parentNode.querySelectorAll('.filter-chip');
    chips.forEach(c => c.classList.remove('active'));
    el.classList.add('active');
    renderMembersList();
}

// Calculate Total Due for a Member
function calculateMemberTotalDue(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member || member.member_type === 'Free' || member.status === 'Pending' || member.is_deleted) return 0;

    let totalExpected = 0;
    let totalPaid = 0;

    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();

    const joinParts = (member.join_date || '2025-01-01').split('-');
    const joinYear = parseInt(joinParts[0]) || 2025;
    const joinMonth = parseInt(joinParts[1]) || 1;
    const fee = parseFloat(member.monthly_fee || 0);

    for (let year = joinYear; year <= currentYear; year++) {
        const startM = year === joinYear ? joinMonth : 1;
        const endM = year === currentYear ? currentMonth : 12;

        for (let m = startM; m <= endM; m++) {
            const sub = state.subscriptions.find(s => s.member_id === memberId && s.year === year && s.month === m);
            totalExpected += fee;
            if (sub) {
                totalPaid += parseFloat(sub.amount_paid || 0);
            }
        }
    }

    const openingArrears = parseFloat(member.opening_arrears || 0);
    const due = (totalExpected + openingArrears) - totalPaid;
    return due > 0 ? due : 0;
}

// Calculate Total Advance Balance for a Member (both in advance_balance and future months paid in subscriptions)
function getMemberAdvanceBalance(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member || member.member_type === 'Free' || member.status === 'Pending' || member.is_deleted) return 0;

    let adv = parseFloat(member.advance_balance || 0);
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;

    (state.subscriptions || []).forEach(s => {
        if (s.member_id === memberId && (s.year > curYear || (s.year === curYear && s.month > curMonth))) {
            adv += parseFloat(s.amount_paid || 0);
        }
    });

    return adv > 0 ? adv : 0;
}
window.getMemberAdvanceBalance = getMemberAdvanceBalance;

// Set or Adjust Total Advance Balance for a Member (handling both unallocated balance and future subscription months)
function setMemberTotalAdvance(member, targetAdvance) {
    if (!member) return;
    targetAdvance = Math.max(0, parseFloat(targetAdvance || 0));
    const currentTotalAdv = getMemberAdvanceBalance(member.id);
    
    if (Math.abs(targetAdvance - currentTotalAdv) < 0.01) {
        return; // No change needed
    }

    if (targetAdvance < currentTotalAdv) {
        // Decrease advance by (currentTotalAdv - targetAdvance)
        let remainingToDeduct = currentTotalAdv - targetAdvance;
        
        // 1. Deduct unallocated advance_balance first
        let unallocated = parseFloat(member.advance_balance || 0);
        if (unallocated > 0) {
            let deductUnalloc = Math.min(unallocated, remainingToDeduct);
            member.advance_balance = unallocated - deductUnalloc;
            remainingToDeduct -= deductUnalloc;
        }

        // 2. If still remaining, rollback future subscriptions in reverse order (latest future month first)
        if (remainingToDeduct > 0) {
            const now = new Date();
            const curYear = now.getFullYear();
            const curMonth = now.getMonth() + 1;

            const futureSubs = (state.subscriptions || []).filter(s => 
                s.member_id === member.id && 
                parseFloat(s.amount_paid || 0) > 0 && 
                (s.year > curYear || (s.year === curYear && s.month > curMonth))
            ).sort((a, b) => {
                if (b.year !== a.year) return b.year - a.year;
                return b.month - a.month;
            });

            for (const sub of futureSubs) {
                const paid = parseFloat(sub.amount_paid || 0);
                const deduct = Math.min(paid, remainingToDeduct);
                sub.amount_paid = paid - deduct;
                sub.due_amount = parseFloat(member.monthly_fee || 0) - sub.amount_paid;
                if (sub.due_amount < 0) sub.due_amount = 0;
                sub.status = sub.amount_paid <= 0 ? 'Unpaid' : (sub.due_amount <= 0 ? 'Paid' : 'Partial');
                if (sub.amount_paid <= 0) {
                    sub.receipt_no = '';
                    sub.last_payment_date = '';
                }
                remainingToDeduct -= deduct;
                if (remainingToDeduct <= 0) break;
            }
        }
    } else {
        // Increase advance by (targetAdvance - currentTotalAdv)
        const diff = targetAdvance - currentTotalAdv;
        member.advance_balance = parseFloat(member.advance_balance || 0) + diff;
        processAdvanceDeductions();
    }
}
window.setMemberTotalAdvance = setMemberTotalAdvance;

// Dynamic helper text for arrears & advance adjustment panel
function updateAdjTypeHelp() {
    const typeEl = document.getElementById('adjType');
    const amountLabel = document.getElementById('adjAmountLabel');
    const amountInput = document.getElementById('adjAmount');
    const helpEl = document.getElementById('adjAmountHelp');
    const memberId = document.getElementById('adjMemberId') ? document.getElementById('adjMemberId').value : '';
    const member = (state.members || []).find(m => m && m.id && m.id.toString() === memberId.toString());
    const curAdv = member ? getMemberAdvanceBalance(member.id) : 0;

    if (!typeEl || !amountInput) return;
    const val = typeEl.value;

    if (val === 'decrease') {
        if (amountLabel) amountLabel.innerText = 'বকেয়া কমানোর পরিমাণ (৳) *';
        amountInput.placeholder = 'টাকার পরিমাণ লিখুন';
        amountInput.min = '0.01';
        if (helpEl) helpEl.innerText = 'সদস্যের প্রারম্ভিক বকেয়া থেকে এই পরিমাণ টাকা বাদ যাবে।';
    } else if (val === 'increase') {
        if (amountLabel) amountLabel.innerText = 'বকেয়া বৃদ্ধির পরিমাণ (৳) *';
        amountInput.placeholder = 'টাকার পরিমাণ লিখুন';
        amountInput.min = '0.01';
        if (helpEl) helpEl.innerText = 'সদস্যের হিসাবে অতিরিক্ত বকেয়া যোগ হবে।';
    } else if (val === 'advance_increase') {
        if (amountLabel) amountLabel.innerText = 'অগ্রিম জমা বৃদ্ধির পরিমাণ (৳) *';
        amountInput.placeholder = 'টাকার পরিমাণ লিখুন';
        amountInput.min = '0.01';
        if (helpEl) helpEl.innerText = 'সদস্যের তহবিলে অতিরিক্ত অগ্রিম টাকা যোগ হবে।';
    } else if (val === 'advance_decrease') {
        if (amountLabel) amountLabel.innerText = 'অগ্রিম কমানোর পরিমাণ (৳) *';
        amountInput.placeholder = `সর্বোচ্চ ৳ ${curAdv.toFixed(0)}`;
        amountInput.min = '0.01';
        if (helpEl) helpEl.innerText = `বর্তমান মোট অগ্রিম জমা: ৳ ${englishToBanglaNum(curAdv.toFixed(0))}। এখান থেকে যত টাকা কমাতে চান তা লিখুন।`;
    } else if (val === 'advance_set') {
        if (amountLabel) amountLabel.innerText = 'নতুন নির্ধারিত মোট অগ্রিম (৳) *';
        amountInput.placeholder = '০ বা কাঙ্ক্ষিত ব্যালেন্স লিখুন';
        amountInput.min = '0';
        if (helpEl) helpEl.innerText = `অগ্রিম পুরোপুরি বাতিল/শূন্য করতে ০ লিখুন (বর্তমান জমা: ৳ ${englishToBanglaNum(curAdv.toFixed(0))})।`;
    }
}
window.updateAdjTypeHelp = updateAdjTypeHelp;

// Modal management
function openModal(modalId) {
    document.getElementById(modalId).classList.add('active');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('active');
}

function closeModalOnOverlay(e) {
    if (e.target.classList.contains('modal-overlay')) {
        e.target.classList.remove('active');
    }
}

// Add Member Fee Auto Adjuster
function adjustFeeAmountInput() {
    const type = document.getElementById('mType').value;
    const customFee = document.getElementById('mCustomFee');
    if (type === 'General') customFee.value = 150;
    else if (type === 'Poor') customFee.value = 100;
    else if (type === 'Free') customFee.value = 0;
}

// Add / Edit Member Form
function handleNewMemberSubmit(e) {
    e.preventDefault();
    const role = state.currentUser.role;
    
    if (role !== 'admin' && role !== 'secretary') {
        alert("আপনার সদস্য যোগ করার অনুমতি নেই!");
        return;
    }

    const editId = document.getElementById('editMemberId').value;
    const name = document.getElementById('mName').value.trim();
    const phone = document.getElementById('mPhone').value.trim();
    const address = document.getElementById('mAddress').value.trim();
    
    let type = 'General';
    let fee = 150;
    
    if (role === 'admin') {
        type = document.getElementById('mType').value;
        fee = parseFloat(document.getElementById('mCustomFee').value);
    }

    if (editId) {
        const mIndex = state.members.findIndex(m => m.id === editId);
        if (mIndex !== -1) {
            state.members[mIndex].name = name;
            state.members[mIndex].phone = phone;
            state.members[mIndex].address = address;
            
            if (role === 'admin') {
                state.members[mIndex].member_type = type;
                state.members[mIndex].monthly_fee = fee;

                const opEl = document.getElementById('mOpeningArrears');
                if (opEl && opEl.value !== '') {
                    state.members[mIndex].opening_arrears = Math.max(0, parseFloat(opEl.value) || 0);
                }

                const advEl = document.getElementById('mAdvanceBalance');
                if (advEl && advEl.value !== '') {
                    const newAdv = Math.max(0, parseFloat(advEl.value) || 0);
                    setMemberTotalAdvance(state.members[mIndex], newAdv);
                }
            }
            
            saveState();
            closeModal('add-member-modal');
            refreshAppUI();
            alert("সদস্যের তথ্য সফলভাবে সংশোধন করা হয়েছে।");
        }
    } else {
        const exists = state.members.some(m => m.phone === phone);
        if (exists) {
            alert("এই মোবাইল নম্বর দিয়ে অলরেডি একজন সদস্য রেজিস্টার করা আছে!");
            return;
        }

        const newId = 'member-' + Date.now();
        const initialStatus = role === 'admin' ? 'Active' : 'Pending';

        const newMember = {
            id: newId,
            name: name,
            phone: phone,
            address: address,
            member_type: type,
            monthly_fee: fee,
            status: initialStatus,
            join_date: new Date().toISOString().split('T')[0]
        };

        if (role === 'admin') {
            const opEl = document.getElementById('mOpeningArrears');
            if (opEl && opEl.value !== '') {
                newMember.opening_arrears = Math.max(0, parseFloat(opEl.value) || 0);
            }
            const advEl = document.getElementById('mAdvanceBalance');
            if (advEl && advEl.value !== '') {
                newMember.advance_balance = Math.max(0, parseFloat(advEl.value) || 0);
            }
        }

        state.members.push(newMember);

        if (initialStatus === 'Active') {
            const now = new Date();
            const currentMonth = now.getMonth() + 1;
            const currentYear = now.getFullYear();

            state.subscriptions.push({
                id: `sub-${newId}-${currentYear}-${currentMonth}`,
                member_id: newId,
                year: currentYear,
                month: currentMonth,
                amount_paid: 0,
                due_amount: fee,
                status: type === 'Free' ? 'Free' : 'Unpaid',
                last_payment_date: ''
            });
        }

        saveState();
        closeModal('add-member-modal');
        
        document.getElementById('newMemberForm').reset();
        document.getElementById('editMemberId').value = '';
        adjustFeeAmountInput();
        
        refreshAppUI();
        
        if (initialStatus === 'Pending') {
            alert("নতুন সদস্যের আবেদন যুক্ত করা হয়েছে। এটি এডমিনের অনুমোদনের পর চূড়ান্ত তালিকায় যুক্ত হবে।");
        } else {
            alert("নতুন সদস্য সফলভাবে সরাসরি যুক্ত করা হয়েছে।");
        }
    }
}

// Toggle Secretary/Admin Arrears Adjustment Panel (Accordion Expand/Collapse)
function toggleArrearsAdjustmentPanel() {
    const secPanel = document.getElementById('secretaryArrearsPanel');
    const toggleIcon = document.getElementById('adjToggleIcon');
    if (!secPanel) return;

    if (secPanel.style.display === 'none' || !secPanel.style.display) {
        secPanel.style.display = 'block';
        if (toggleIcon) toggleIcon.className = 'fa-solid fa-chevron-up';
    } else {
        secPanel.style.display = 'none';
        if (toggleIcon) toggleIcon.className = 'fa-solid fa-chevron-down';
    }
}

// ================== MEMBER TRANSACTION STATEMENT ==================

// Global variable to track active statement member
var statementActiveMemberId = null;

function showMemberStatement(memberId) {
    var member = state.members.find(function(m) { return m.id === memberId; });
    if (!member) return;

    statementActiveMemberId = memberId;

    // Set member info in the modal header
    var realIndex = state.members.findIndex(function(m) { return m.id === member.id; }) + 1;
    var memberNum = englishToBanglaNum(String(realIndex).padStart(2, '0'));

    document.getElementById('statementModalName').innerHTML = '<i class="fa-solid fa-file-lines" style="margin-right:6px;"></i> লেনদেন বিবরণী';
    document.getElementById('stmtMemberName').innerHTML = member.name + ' <small style="color:var(--text-muted);font-weight:normal;">(সদস্য নং: ' + memberNum + ')</small>';
    document.getElementById('stmtMemberPhone').innerHTML = '<i class="fa-solid fa-phone"></i> ' + (member.phone ? englishToBanglaNum(member.phone) : '—');

    var typeClass = 'general';
    var typeLabel = 'সাধারণ';
    if (member.member_type === 'Poor') { typeClass = 'poor'; typeLabel = 'দরিদ্র'; }
    else if (member.member_type === 'Free') { typeClass = 'free'; typeLabel = 'ফ্রি (মওকুফ)'; }
    document.getElementById('stmtMemberType').innerHTML = '<span class="member-type-badge ' + typeClass + '">' + typeLabel + ' - ৳ ' + englishToBanglaNum((member.monthly_fee || 0).toString()) + '</span>';

    // Populate year selector dynamically
    var yearSelect = document.getElementById('statementYearSelect');
    var currentYear = new Date().getFullYear();
    var joinParts = (member.join_date || '2025-01-01').split('-');
    var joinYear = parseInt(joinParts[0]) || 2025;
    var startYear = Math.min(joinYear, 2025);
    var endYear = currentYear + 1;

    yearSelect.innerHTML = '';
    for (var y = endYear; y >= startYear; y--) {
        var opt = document.createElement('option');
        opt.value = y;
        opt.textContent = englishToBanglaNum(y.toString());
        if (y === currentYear) opt.selected = true;
        yearSelect.appendChild(opt);
    }

    // Set advance balance
    var advanceVal = getMemberAdvanceBalance(member.id);
    document.getElementById('stmtAdvanceBalance').innerHTML = advanceVal > 0 
        ? '৳ ' + englishToBanglaNum(advanceVal.toFixed(0)) 
        : '৳ ০';

    // Render the table for the selected year
    renderStatementTable();

    openModal('member-statement-modal');
}

function renderStatementTable() {
    var memberId = statementActiveMemberId;
    if (!memberId) return;

    var member = state.members.find(function(m) { return m.id === memberId; });
    if (!member) return;

    var yearSelect = document.getElementById('statementYearSelect');
    var selectedYear = parseInt(yearSelect.value) || new Date().getFullYear();

    var months = ['জানুয়ারি', 'ফেব্রুয়ারী', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
    var now = new Date();
    var currentYear = now.getFullYear();
    var currentMonth = now.getMonth() + 1;

    var joinParts = (member.join_date || '2025-01-01').split('-');
    var joinYear = parseInt(joinParts[0]) || 2025;
    var joinMonth = parseInt(joinParts[1]) || 1;
    var fee = member.member_type === 'Free' ? 0 : (parseFloat(member.monthly_fee) || 0);

    // Calculate opening arrears before selectedYear
    var runningArrear = parseFloat(member.opening_arrears || 0);
    if (joinYear < selectedYear) {
        for (var yy = joinYear; yy < selectedYear; yy++) {
            var sM = yy === joinYear ? joinMonth : 1;
            for (var mm = sM; mm <= 12; mm++) {
                var subPrev = state.subscriptions.find(function(s) { return s.member_id === memberId && s.year === yy && s.month === mm; });
                var monthFee = member.member_type === 'Free' ? 0 : (parseFloat(member.monthly_fee) || 0);
                var paidPrev = subPrev ? parseFloat(subPrev.amount_paid || 0) : 0;
                runningArrear = (runningArrear + monthFee) - paidPrev;
            }
        }
    }

    var openingArrearForYear = Math.max(0, runningArrear);
    var totalPaidSum = 0;
    var totalFeeSum = 0;
    var finalDue = 0;

    var tbody = document.getElementById('statementTableBody');
    tbody.innerHTML = '';

    // Opening arrears row if applicable
    if (openingArrearForYear > 0) {
        var arrearRow = document.createElement('tr');
        arrearRow.className = 'stmt-arrear-row';
        arrearRow.innerHTML = '<td class="col-desc">পূর্ববর্তী বকেয়া</td>' +
            '<td class="col-amt">—</td>' +
            '<td class="col-amt">—</td>' +
            '<td class="col-mode">—</td>' +
            '<td class="col-collector">—</td>' +
            '<td class="col-amt stmt-arrear-amt">৳ ' + englishToBanglaNum(openingArrearForYear.toFixed(0)) + '</td>';
        tbody.appendChild(arrearRow);
    }

    for (var i = 0; i < months.length; i++) {
        var monthName = months[i];
        var mNum = i + 1;
        var isFutureMonth = (selectedYear > currentYear) || (selectedYear === currentYear && mNum > currentMonth);
        var isBeforeJoin = (selectedYear === joinYear && mNum < joinMonth) || (selectedYear < joinYear);

        var sub = state.subscriptions.find(function(s) { return s.member_id === memberId && s.year === selectedYear && s.month === mNum; });

        var monthlyFee = fee;
        var paid = sub ? parseFloat(sub.amount_paid || 0) : 0;
        var receiptNo = sub && sub.receipt_no ? englishToBanglaNum(sub.receipt_no.toString()) : '—';

        var collector = sub && sub.collector ? sub.collector : '';
        if (!collector && sub && sub.last_payment_date) {
            var matchingTx = state.transactions.find(function(t) { return t.member_id === memberId && t.date === sub.last_payment_date; });
            if (matchingTx) collector = matchingTx.created_by || matchingTx.collected_by || '';
        }

        var statusText = '';
        var rowStyle = '';

        if (isBeforeJoin) {
            rowStyle = 'background-color: #f9f9f9; color: #ccc;';
            statusText = '<span style="color:#ccc;">—</span>';
            monthlyFee = 0;
            paid = 0;
        } else if (isFutureMonth) {
            rowStyle = 'background-color: #fafafa; color: #999;';
            if (paid > 0) {
                statusText = '<span style="color:#1b5e20; font-weight:bold;">পরিশোধিত (অগ্রিম)</span>';
                totalPaidSum += paid;
            } else {
                statusText = '<span style="color:#999;">আসন্ন</span>';
            }
            monthlyFee = 0;
        } else {
            var currentMonthBokia = Math.max(0, runningArrear);
            var totalClaim = Math.max(0, runningArrear + monthlyFee);
            runningArrear = (runningArrear + monthlyFee) - paid;
            var remainingDue = Math.max(0, runningArrear);

            totalFeeSum += monthlyFee;
            totalPaidSum += paid;

            if (member.member_type === 'Free') {
                statusText = '<span style="color:#1565c0; font-weight:bold;">মওকুফ</span>';
            } else if (remainingDue > 0) {
                statusText = '<span style="color:#b71c1c; font-weight:700;">৳ ' + englishToBanglaNum(remainingDue.toFixed(0)) + '</span>';
            } else {
                statusText = '<span style="color:#1b5e20; font-weight:700;">পরিশোধিত ✓</span>';
            }
        }

        finalDue = Math.max(0, runningArrear);

        var tr = document.createElement('tr');
        tr.style.cssText = rowStyle;
        tr.innerHTML = '<td class="col-desc stmt-month-cell">' + monthName + '</td>' +
            '<td class="col-amt">' + (!isBeforeJoin && !isFutureMonth && monthlyFee > 0 ? '৳ ' + englishToBanglaNum(monthlyFee.toFixed(0)) : '—') + '</td>' +
            '<td class="col-amt' + (paid > 0 ? ' rpt-amt-inc' : '') + '">' + (paid > 0 ? '৳ ' + englishToBanglaNum(paid.toFixed(0)) : '—') + '</td>' +
            '<td class="col-mode">' + (isBeforeJoin ? '—' : receiptNo) + '</td>' +
            '<td class="col-collector">' + (collector || '—') + '</td>' +
            '<td class="col-amt">' + statusText + '</td>';
        tbody.appendChild(tr);
    }

    // Total row
    var totalRow = document.createElement('tr');
    totalRow.className = 'stmt-total-row';
    totalRow.innerHTML = '<td class="col-desc">সর্বমোট</td>' +
        '<td class="col-amt">৳ ' + englishToBanglaNum(totalFeeSum.toFixed(0)) + '</td>' +
        '<td class="col-amt rpt-amt-inc">৳ ' + englishToBanglaNum(totalPaidSum.toFixed(0)) + '</td>' +
        '<td class="col-mode">—</td>' +
        '<td class="col-collector">—</td>' +
        '<td class="col-amt' + (finalDue > 0 ? ' rpt-amt-exp' : ' rpt-amt-inc') + '">' + (finalDue > 0 ? '৳ ' + englishToBanglaNum(finalDue.toFixed(0)) : 'পরিশোধিত ✓') + '</td>';
    tbody.appendChild(totalRow);

    // Update summary cards
    document.getElementById('stmtTotalPaid').innerHTML = '৳ ' + englishToBanglaNum(totalPaidSum.toFixed(0));
    document.getElementById('stmtTotalDue').innerHTML = finalDue > 0 ? '৳ ' + englishToBanglaNum(finalDue.toFixed(0)) : '৳ ০';

    var advanceVal = getMemberAdvanceBalance(member.id);
    document.getElementById('stmtAdvanceBalance').innerHTML = advanceVal > 0 
        ? '৳ ' + englishToBanglaNum(advanceVal.toFixed(0)) 
        : '৳ ০';
}

// Open Member Details (Hides monthly calendar grid as requested)
function openMemberDetails(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    state.activeMemberId = memberId;

    const cleanPhone = (member.phone || '').replace(/[^0-9]/g, '');
    document.getElementById('mdModalPhone').innerHTML = `
        <div style="display: flex; gap: 8px; align-items: center; margin-top: 4px; flex-wrap: wrap;">
            <a href="tel:${cleanPhone}" style="display: inline-flex; align-items: center; gap: 5px; color: var(--primary-color); font-weight: bold; text-decoration: none; background: var(--primary-light); padding: 4px 10px; border-radius: 6px; border: 1px solid var(--primary-color); font-size: 12px;">
                <i class="fa-solid fa-phone-flip"></i> ${englishToBanglaNum(member.phone)} (কল করুন)
            </a>
        </div>
    `;
    document.getElementById('mdModalAddress').innerHTML = `<i class="fa-solid fa-location-dot"></i> ${member.address}`;
    
    let typeClass = 'general';
    let typeLabel = 'সাধারণ সদস্য';
    if (member.member_type === 'Poor') { typeClass = 'poor'; typeLabel = 'দরিদ্র সদস্য'; }
    else if (member.member_type === 'Free') { typeClass = 'free'; typeLabel = 'ফ্রি সদস্য (মওকুফ)'; }
    
    document.getElementById('mdModalType').innerHTML = `<span class="member-type-badge ${typeClass}">${typeLabel}</span>`;
    
    const totalDue = calculateMemberTotalDue(memberId);
    const advanceVal = getMemberAdvanceBalance(memberId);

    if (advanceVal > 0) {
        document.getElementById('mdModalTotalDue').innerHTML = `<div style="text-align: right;"><span class="text-muted" style="text-decoration: line-through; font-size: 13px; display: block; margin-bottom: 2px; color: var(--text-muted) !important;">বকেয়া: ৳ ০.০০</span><span style="color: var(--success-color); font-size: 18px; font-weight: bold; display: block;">অগ্রিম জমা: ৳ ${englishToBanglaNum(advanceVal.toFixed(2))}</span></div>`;
    } else {
        document.getElementById('mdModalTotalDue').innerText = `৳ ${englishToBanglaNum(totalDue.toFixed(2))}`;
        document.getElementById('mdModalTotalDue').className = totalDue > 0 ? 'text-danger' : 'text-success';
    }

    const editBtn = document.getElementById('mdEditBtn');
    editBtn.onclick = () => {
        closeModal('member-details-modal');
        openEditMemberForm(member.id);
    };

    const deleteBtn = document.getElementById('mdDeleteBtn');
    deleteBtn.onclick = () => {
        closeModal('member-details-modal');
        deleteMember(member.id);
    };

    const role = state.currentUser.role;
    const canCollect = role === 'cashier';
    const easyPay = document.getElementById('easyPaymentPanel');
    const presPanel = document.getElementById('presidentWaiverPanel');
    
    // Only cashier can collect regular subscription payments
    if (canCollect && member.member_type !== 'Free') {
        easyPay.style.display = 'block';
        document.getElementById('epMemberId').value = memberId;
        document.getElementById('epTotalDueHidden').value = totalDue;
        document.getElementById('epAmount').value = '';
        document.getElementById('epAmount').removeAttribute('max'); // Remove max limit so they can pay any amount!
        document.getElementById('epReceiptNo').value = '';
        const nowDt = new Date();
        const curMStart = nowDt.getFullYear() + '-' + String(nowDt.getMonth() + 1).padStart(2, '0') + '-01';
        if (document.getElementById('epDate')) { document.getElementById('epDate').min = curMStart; }
        
        // Programmatically bind events for absolute cross-browser reliability
        const epAmountInput = document.getElementById('epAmount');
        if (epAmountInput) {
            epAmountInput.removeEventListener('input', calculateRealtimeNextDue);
            epAmountInput.removeEventListener('keyup', calculateRealtimeNextDue);
            epAmountInput.removeEventListener('change', calculateRealtimeNextDue);
            
            epAmountInput.addEventListener('input', calculateRealtimeNextDue);
            epAmountInput.addEventListener('keyup', calculateRealtimeNextDue);
            epAmountInput.addEventListener('change', calculateRealtimeNextDue);
        }
        
        calculateRealtimeNextDue();
    } else {
        easyPay.style.display = 'none';
    }

    // Only President can see and apply fee waivers
    if (role === 'president' && member.member_type !== 'Free' && totalDue > 0) {
        if (presPanel) {
            presPanel.style.display = 'block';
            document.getElementById('wpMemberId').value = memberId;
            document.getElementById('wpAmount').value = '';
            document.getElementById('wpAmount').max = totalDue;
            document.getElementById('wpReason').value = '';
        }
    } else {
        if (presPanel) presPanel.style.display = 'none';
    }

    // Only Secretary and Admin can see the toggle button for arrears adjustments
    const secPanel = document.getElementById('secretaryArrearsPanel');
    const toggleBtn = document.getElementById('toggleArrearsPanelBtn');
    const toggleIcon = document.getElementById('adjToggleIcon');

    // Collapsed by default when modal opens
    if (secPanel) secPanel.style.display = 'none';
    if (toggleIcon) toggleIcon.className = 'fa-solid fa-chevron-down';

    if ((role === 'admin' || role === 'secretary') && member.member_type !== 'Free') {
        if (toggleBtn) toggleBtn.style.display = 'flex';
        document.getElementById('adjMemberId').value = memberId;
        document.getElementById('adjAmount').value = '';
        document.getElementById('adjReason').value = '';

        // Update live balance info inside panel
        const balInfo = document.getElementById('adjMemberBalanceInfo');
        if (balInfo) {
            const curDue = calculateMemberTotalDue(member.id);
            const curAdv = getMemberAdvanceBalance(member.id);
            const opArr = parseFloat(member.opening_arrears || 0);
            balInfo.innerHTML = `
                <div style="font-weight: 600; color: var(--primary-color); margin-bottom: 4px;">
                    <i class="fa-solid fa-circle-info"></i> সদস্যের বর্তমান হিসাব স্থিতি:
                </div>
                <div style="display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                    <span>চলতি বকেয়া: <b style="color: ${curDue > 0 ? 'var(--danger-color)' : 'var(--success-color)'};">৳ ${englishToBanglaNum(curDue.toFixed(0))}</b></span>
                    <span>প্রারম্ভিক বকেয়া: <b>৳ ${englishToBanglaNum(opArr.toFixed(0))}</b></span>
                    <span>মোট অগ্রিম জমা: <b style="color: var(--success-color);">৳ ${englishToBanglaNum(curAdv.toFixed(0))}</b></span>
                </div>
            `;
        }
        if (typeof updateAdjTypeHelp === 'function') updateAdjTypeHelp();
    } else {
        if (toggleBtn) toggleBtn.style.display = 'none';
    }

    // Render dynamic action buttons in details modal
    const actionSection = document.getElementById('mdActionButtonsSection');
    if (actionSection) {
        actionSection.innerHTML = '';
        
        // 1. Suspend / Activate button for General Secretary and Admin
        if (role === 'secretary' || role === 'admin') {
            const isSuspended = member.status === 'Suspended';
            const suspendBtn = document.createElement('button');
            suspendBtn.className = isSuspended ? 'btn btn-primary' : 'btn btn-secondary';
            suspendBtn.style.backgroundColor = isSuspended ? '#28a745' : '#fd7e14';
            suspendBtn.style.borderColor = isSuspended ? '#28a745' : '#fd7e14';
            suspendBtn.style.color = '#fff';
            suspendBtn.style.fontWeight = 'bold';
            suspendBtn.innerHTML = isSuspended ? '<i class="fa-solid fa-user-check"></i> সদস্যপদ সক্রিয় করুন' : '<i class="fa-solid fa-user-slash"></i> সদস্যপদ স্থগিত করুন';
            suspendBtn.onclick = () => {
                toggleMemberSuspension(member.id);
            };
            actionSection.appendChild(suspendBtn);
        }

        // 2. Deletion Requests & Soft Deletion Approval
        if (role === 'admin') {
            if (member.delete_requested) {
                const row = document.createElement('div');
                row.style.display = 'flex';
                row.style.gap = '8px';
                
                const approveBtn = document.createElement('button');
                approveBtn.className = 'btn btn-primary';
                approveBtn.style.flex = '1';
                approveBtn.style.backgroundColor = '#dc3545';
                approveBtn.style.borderColor = '#dc3545';
                approveBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i> ডিলিট অনুমোদন';
                approveBtn.onclick = () => {
                    approveDeletionRequest(member.id);
                };

                const rejectBtn = document.createElement('button');
                rejectBtn.className = 'btn btn-secondary';
                rejectBtn.style.flex = '1';
                rejectBtn.innerHTML = '<i class="fa-solid fa-xmark"></i> বাতিল করুন';
                rejectBtn.onclick = () => {
                    rejectDeletionRequest(member.id);
                };

                row.appendChild(approveBtn);
                row.appendChild(rejectBtn);
                actionSection.appendChild(row);
            }
        } else if (role === 'secretary') {
            // Only General Secretary can request deletion
            if (member.delete_requested) {
                const pendingLabel = document.createElement('button');
                pendingLabel.className = 'btn btn-secondary';
                pendingLabel.disabled = true;
                pendingLabel.style.backgroundColor = '#ffc107';
                pendingLabel.style.borderColor = '#ffc107';
                pendingLabel.style.color = '#000';
                pendingLabel.style.fontWeight = 'bold';
                pendingLabel.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> ডিলিট আবেদন পেন্ডিং রয়েছে';
                actionSection.appendChild(pendingLabel);
            } else {
                const requestBtn = document.createElement('button');
                requestBtn.className = 'btn btn-secondary';
                requestBtn.style.borderColor = '#dc3545';
                requestBtn.style.color = '#dc3545';
                requestBtn.style.background = 'white';
                requestBtn.innerHTML = '<i class="fa-solid fa-trash-can-arrow-up"></i> সদস্য বাতিল (ডিলিট) আবেদন করুন';
                requestBtn.onclick = () => {
                    requestMemberDeletion(member.id);
                };
                actionSection.appendChild(requestBtn);
            }
        }
    }

    // Configure Send Due SMS button (show for committee roles whenever member has dues; guide user if phone missing)
    const sendSmsBtn = document.getElementById('mdSendSmsBtn');
    if (sendSmsBtn) {
        if ((role === 'admin' || role === 'secretary' || role === 'cashier' || role === 'president') && totalDue > 0) {
            sendSmsBtn.style.display = 'flex';
            const cleanPh = cleanBDPhoneNumber(member.phone);
            if (!cleanPh || cleanPh.length !== 11) {
                sendSmsBtn.innerHTML = '<i class="fa-solid fa-comment-sms"></i> বকেয়া এসএমএস পাঠান (মোবাইল নম্বর যোগ করুন)';
                sendSmsBtn.style.opacity = '0.78';
            } else {
                sendSmsBtn.innerHTML = '<i class="fa-solid fa-comment-sms"></i> বকেয়া এসএমএস নোটিশ পাঠান';
                sendSmsBtn.style.opacity = '1';
            }
            sendSmsBtn.onclick = () => openSendMemberDueSmsModal(member.id);
        } else {
            sendSmsBtn.style.display = 'none';
        }
    }

    openModal('member-details-modal');
}

// Real-time "Next Due" calculation (with defensive DB fallback and NaN safety)
function calculateRealtimeNextDue() {
    const totalDueEl = document.getElementById('epTotalDueHidden');
    const epAmountEl = document.getElementById('epAmount');
    const epNextDueTextEl = document.getElementById('epNextDueText');
    
    if (!epNextDueTextEl) return;
    
    let totalDue = totalDueEl ? parseFloat(totalDueEl.value) : NaN;
    if (isNaN(totalDue)) {
        const member = state.members.find(m => m.id === state.activeMemberId);
        totalDue = member ? calculateMemberTotalDue(member.id) : 0;
    }
    
    const paidInput = epAmountEl ? parseFloat(epAmountEl.value) : 0;
    const nextDue = totalDue - (isNaN(paidInput) ? 0 : paidInput);
    
    if (nextDue < 0) {
        const advanceCredit = Math.abs(nextDue);
        epNextDueTextEl.innerHTML = `<span style="color: var(--success-color); font-weight: bold;">৳ ০.০০ (অগ্রিম জমা: ৳ ${englishToBanglaNum(advanceCredit.toFixed(2))})</span>`;
    } else {
        const finalNextDue = nextDue > 0 ? nextDue : 0;
        epNextDueTextEl.innerHTML = `<span style="color: var(--primary-color); font-weight: bold;">৳ ${englishToBanglaNum(finalNextDue.toFixed(2))}</span>`;
    }
}

// Handle Easy Payment Submission
function handleEasyPaymentSubmit(e) {
    e.preventDefault();

    const memberId = document.getElementById('epMemberId').value;
    const totalPaid = parseFloat(document.getElementById('epAmount').value);
    const receiptNo = document.getElementById('epReceiptNo').value.trim();
    const date = document.getElementById('epDate').value;
    const mode = 'CASH'; // Default mode is Cash

    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    if (totalPaid <= 0) {
        alert("দয়া করে সঠিক অর্থ পরিশোধ এন্ট্রি দিন!");
        return;
    }

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonthLimit = now.getMonth() + 1;

    const joinParts = (member.join_date || '2025-01-01').split('-');
    const joinYear = parseInt(joinParts[0]) || 2025;
    const joinMonth = parseInt(joinParts[1]) || 1;

    // Step 1: If member has negative opening arrears (advance credit from audit), first satisfy past months from join date
    if (parseFloat(member.opening_arrears || 0) < 0) {
        let credit = Math.abs(parseFloat(member.opening_arrears));
        for (let year = joinYear; year <= currentYear && credit > 0; year++) {
            const startM = year === joinYear ? joinMonth : 1;
            const endM = year === currentYear ? currentMonthLimit : 12;

            for (let m = startM; m <= endM && credit > 0; m++) {
                let sub = state.subscriptions.find(s => s.member_id === memberId && s.year === year && s.month === m);
                if (!sub) {
                    sub = {
                        id: `sub-${memberId}-${year}-${m}`,
                        member_id: memberId,
                        year: year,
                        month: m,
                        amount_paid: 0,
                        due_amount: member.monthly_fee,
                        status: 'Unpaid',
                        last_payment_date: ''
                    };
                    state.subscriptions.push(sub);
                }

                const currentDue = member.monthly_fee - parseFloat(sub.amount_paid || 0);
                if (currentDue > 0) {
                    const payFromCredit = Math.min(credit, currentDue);
                    sub.amount_paid = parseFloat(sub.amount_paid || 0) + payFromCredit;
                    sub.due_amount = member.monthly_fee - sub.amount_paid;
                    sub.status = sub.due_amount <= 0 ? 'Paid' : 'Partial';
                    if (!sub.receipt_no) sub.receipt_no = 'অডিট সমন্বয়';
                    if (!sub.last_payment_date) sub.last_payment_date = (member.join_date || '2026-07-01');
                    credit -= payFromCredit;
                }
            }
        }
        member.opening_arrears = -credit;
    }

    // Step 1b: Settle any positive opening_arrears (previous due) first before monthly subscriptions
    let remainingPaid = totalPaid;
    const positiveOpening = parseFloat(member.opening_arrears || 0);
    if (positiveOpening > 0 && remainingPaid > 0) {
        const payForOpening = Math.min(remainingPaid, positiveOpening);
        member.opening_arrears = parseFloat((positiveOpening - payForOpening).toFixed(2));
        remainingPaid = parseFloat((remainingPaid - payForOpening).toFixed(2));
    }

    // Step 2: Chronologically allocate remaining cash payment to unpaid months up to current month limit
    for (let year = joinYear; year <= currentYear && remainingPaid > 0; year++) {
        const startM = year === joinYear ? joinMonth : 1;
        const endM = year === currentYear ? currentMonthLimit : 12;

        for (let m = startM; m <= endM && remainingPaid > 0; m++) {
            let sub = state.subscriptions.find(s => s.member_id === memberId && s.year === year && s.month === m);
            if (!sub) {
                sub = {
                    id: `sub-${memberId}-${year}-${m}`,
                    member_id: memberId,
                    year: year,
                    month: m,
                    amount_paid: 0,
                    due_amount: member.monthly_fee,
                    status: 'Unpaid',
                    last_payment_date: ''
                };
                state.subscriptions.push(sub);
            }

            const currentDue = member.monthly_fee - parseFloat(sub.amount_paid || 0);
            if (currentDue > 0) {
                const payForThisMonth = Math.min(remainingPaid, currentDue);
                
                sub.amount_paid = parseFloat(sub.amount_paid || 0) + payForThisMonth;
                sub.due_amount = member.monthly_fee - sub.amount_paid;
                sub.status = sub.due_amount <= 0 ? 'Paid' : 'Partial';
                sub.last_payment_date = date;
                sub.receipt_no = receiptNo;

                remainingPaid -= payForThisMonth;
            }
        }
    }

    // Step 3: Any extra money goes to advance balance and is immediately applied to future advance months with receiptNo
    let descriptionText = `${member.name} - চাঁদা আদায় (রশিদ নং: ${englishToBanglaNum(receiptNo)})`;
    if (remainingPaid > 0) {
        member.advance_balance = parseFloat(member.advance_balance || 0) + remainingPaid;
        descriptionText += ` [অগ্রিম জমা: ৳ ${englishToBanglaNum(remainingPaid.toFixed(2))}]`;
        processAdvanceDeductions(receiptNo, date);
    }

    // Step 4: Record Transaction Entry
    const txId = 'tx-sub-' + Date.now();
    state.transactions.unshift({
        id: txId,
        transaction_type: 'INCOME',
        category: 'Subscription',
        amount: totalPaid,
        payment_mode: mode,
        description: descriptionText,
        date: date,
        member_id: memberId,
        receipt_no: receiptNo,
        created_by: state.currentUser.role,
        created_at: new Date().toISOString()
    });

    saveState();
    closeModal('member-details-modal');
    refreshAppUI();

    // Step 5: Automatically Dispatch Confirmation SMS to Member's Mobile
    let smsSent = false;
    const cleanPhone = cleanBDPhoneNumber(member.phone);
    const gw = state.settings.sms_gateway || DEFAULT_SETTINGS.sms_gateway || {};

    if (gw.api_key && cleanPhone && cleanPhone.length === 11) {
        const mosqueName = state.settings.mosque_name || state.settings.mosqueName || (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS.mosque_name : 'পূর্ব মোহাজের পাড়া জামে মসজিদ');
        const realIdx = state.members.findIndex(m => m.id === member.id) + 1;
        const memberNumBN = englishToBanglaNum(String(realIdx).padStart(2, '0'));
        let tpl = gw.payment_template || (DEFAULT_SETTINGS.sms_gateway && DEFAULT_SETTINGS.sms_gateway.payment_template) || 'সম্মানিত {name}, {mosque_name}-এ আপনার চাঁদা ৳{amount} (রশিদ নং: {receipt_no}) সফলভাবে জমা হয়েছে। ধন্যবাদ।';
        const smsMsg = tpl
            .replace(/{name}/g, member.name)
            .replace(/{member_no}/g, memberNumBN)
            .replace(/{amount}/g, englishToBanglaNum(totalPaid.toFixed(0)))
            .replace(/{receipt_no}/g, englishToBanglaNum(receiptNo))
            .replace(/{mosque_name}/g, mosqueName);

        smsSent = true;
        sendBulkSmsDhakaApi({
            apikey: gw.api_key,
            callerID: gw.caller_id || '1234',
            number: cleanPhone,
            message: smsMsg
        }).then(res => {
            if (res && res.success) {
                console.log(`পেমেন্ট নিশ্চিতকরণ এসএমএস সফলভাবে পৌঁছেছে (${cleanPhone})`);
            } else {
                console.warn(`পেমেন্ট এসএমএস পাঠানো যায়নি:`, res);
            }
        }).catch(err => {
            console.warn(`পেমেন্ট এসএমএস সার্ভার এরর:`, err);
        });
    }

    const smsNotice = smsSent ? `\n(সদস্যের মোবাইলে পেমেন্ট নিশ্চিতকরণ এসএমএস পাঠানো হয়েছে)` : '';
    if (remainingPaid > 0) {
        alert(`৳ ${englishToBanglaNum(totalPaid.toString())} চাঁদা আদায় সফল হয়েছে। এর মধ্যে ৳ ${englishToBanglaNum(remainingPaid.toFixed(2))} সদস্যের অ্যাকাউন্টে অগ্রিম হিসেবে জমা রাখা হয়েছে।${smsNotice}`);
    } else {
        alert(`৳ ${englishToBanglaNum(totalPaid.toString())} চাঁদা আদায় সফলভাবে রশিদ নম্বর ${englishToBanglaNum(receiptNo)} সহ রেকর্ড করা হয়েছে।${smsNotice}`);
    }
}
// Open Edit Member Form
function openEditMemberForm(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    document.getElementById('editMemberId').value = member.id;
    document.getElementById('mName').value = member.name;
    document.getElementById('mPhone').value = member.phone;
    document.getElementById('mAddress').value = member.address;
    
    document.getElementById('addMemberModalTitle').innerText = 'সদস্যের তথ্য সংশোধন';
    document.getElementById('saveMemberBtn').innerText = 'সংশোধন সংরক্ষণ করুন';

    const adminFinGroup = document.getElementById('mAdminFinancialGroup');
    if (state.currentUser.role === 'admin') {
        document.getElementById('mType').value = member.member_type;
        document.getElementById('mCustomFee').value = member.monthly_fee;

        if (adminFinGroup) {
            adminFinGroup.style.display = 'block';
            const opEl = document.getElementById('mOpeningArrears');
            const advEl = document.getElementById('mAdvanceBalance');
            if (opEl) opEl.value = parseFloat(member.opening_arrears || 0);
            if (advEl) advEl.value = getMemberAdvanceBalance(member.id);
        }
    } else {
        if (adminFinGroup) adminFinGroup.style.display = 'none';
    }

    openModal('add-member-modal');
}

// Reset member form
document.getElementById('addMemberBtn').addEventListener('click', () => {
    document.getElementById('editMemberId').value = '';
    document.getElementById('newMemberForm').reset();
    document.getElementById('addMemberModalTitle').innerText = 'নতুন সদস্য যুক্ত করুন';
    document.getElementById('saveMemberBtn').innerText = 'সংরক্ষণ করুন';
    
    const adminFinGroup = document.getElementById('mAdminFinancialGroup');
    if (adminFinGroup) {
        if (state.currentUser && state.currentUser.role === 'admin') {
            adminFinGroup.style.display = 'block';
            const opEl = document.getElementById('mOpeningArrears');
            const advEl = document.getElementById('mAdvanceBalance');
            if (opEl) opEl.value = '0';
            if (advEl) advEl.value = '0';
        } else {
            adminFinGroup.style.display = 'none';
        }
    }
    adjustFeeAmountInput();
});

// Admin Only: Delete member
function deleteMember(id) {
    if (state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন সদস্য বাতিল করতে পারবেন!");
        return;
    }

    const member = state.members.find(m => m.id === id);
    if (!member) return;

    if (confirm(`আপনি কি নিশ্চিতভাবে "${member.name}"-কে সদস্য তালিকা থেকে বাদ দিতে চান?`)) {
        member.status = 'Inactive';
        saveState();
        refreshAppUI();
        alert("সদস্যকে সফলভাবে তালিকা থেকে বাদ দেওয়া হয়েছে।");
    }
}

// Add Custom Income, Expense & Transfer Transaction Form
function setTxFormType(type) {
    state.txFormType = type;
    document.getElementById('txType').value = type;

    const incBtn = document.getElementById('txTypeIncomeBtn');
    const expBtn = document.getElementById('txTypeExpenseBtn');
    const trfBtn = document.getElementById('txTypeTransferBtn');
    const modeGroup = document.getElementById('txModeGroup');

    if (incBtn) incBtn.className = type === 'INCOME' ? 'btn btn-primary' : 'btn btn-secondary';
    if (expBtn) expBtn.className = type === 'EXPENSE' ? 'btn btn-primary' : 'btn btn-secondary';
    if (trfBtn) trfBtn.className = type === 'TRANSFER' ? 'btn btn-primary' : 'btn btn-secondary';

    if (modeGroup) {
        modeGroup.style.display = type === 'TRANSFER' ? 'none' : 'block';
    }

    const catLabel = document.getElementById('txCategoryLabel');
    if (catLabel) {
        catLabel.innerText = type === 'TRANSFER' ? 'স্থানান্তরের দিক/ধরন *' : 'খাত/ক্যাটাগরি *';
    }

    updateCategoryDropdown();
}

function updateCategoryDropdown() {
    const dropdown = document.getElementById('txCategory');
    if (!dropdown) return;
    dropdown.innerHTML = '';

    const incomeCats = [
        { value: 'Jummah', label: 'জুমার চাঁদা' },
        { value: 'Donation', label: 'অনুদান (দান)' },
        { value: 'LandLease', label: 'জমির খাজনা/লিজ' },
        { value: 'Admission', label: 'ভর্তি ফি (নতুন সদস্য)' },
        { value: 'Others_Income', label: 'অন্যান্য আয়' }
    ];

    const expenseCats = [
        { value: 'ElectricityBill', label: 'বিদ্যুৎ বিল' },
        { value: 'ImamSalary', label: 'ইমাম সাহেবের বেতন' },
        { value: 'MuazzinSalary', label: 'মুয়াজ্জিনের বেতন' },
        { value: 'KhatibSalary', label: 'খতিবের বেতন' },
        { value: 'Maintenance', label: 'মসজিদ সংস্কার/রক্ষণাবেক্ষণ' },
        { value: 'Others_Expense', label: 'অন্যান্য ব্যয়' }
    ];

    const transferCats = [
        { value: 'Transfer_Deposit', label: 'ক্যাশ থেকে ব্যাংকে জমা (হাতে নগদ কমবে, ব্যাংক বাড়বে)' },
        { value: 'Transfer_Withdrawal', label: 'ব্যাংক থেকে ক্যাশে উত্তোলন (ব্যাংক কমবে, হাতে নগদ বাড়বে)' }
    ];

    let targetList = incomeCats;
    if (state.txFormType === 'EXPENSE') targetList = expenseCats;
    else if (state.txFormType === 'TRANSFER') targetList = transferCats;

    targetList.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.value;
        opt.innerText = c.label;
        dropdown.appendChild(opt);
    });

    // Run verification immediately to sync the validation status
    handleCategoryChange();
}

// Dynamically handle description field validation based on category selection
function handleCategoryChange() {
    const categorySelect = document.getElementById('txCategory');
    const descLabel = document.getElementById('txDescriptionLabel');
    const descInput = document.getElementById('txDescription');
    
    if (!categorySelect || !descLabel || !descInput) return;
    
    const category = categorySelect.value;
    if (category === 'Others_Expense' || category === 'Others_Income' || (category && category.startsWith('Transfer_'))) {
        descLabel.innerHTML = 'বিবরণ (বাধ্যতামূলক) <span class="text-danger" style="color: var(--danger-color);">*</span>';
        descInput.required = true;
        if (category === 'Transfer_Deposit') {
            descInput.placeholder = "যেমন: সোনালী ব্যাংকে নগদ অর্থ জমা";
        } else if (category === 'Transfer_Withdrawal') {
            descInput.placeholder = "যেমন: মসজিদ ব্যয়ের জন্য ব্যাংক থেকে উত্তোলন";
        } else {
            descInput.placeholder = "এখানে লেনদেনের বিবরণ বা কারণ বিস্তারিত লিখুন (বাধ্যতামূলক)...";
        }
        descInput.style.borderColor = 'var(--danger-color)';
    } else {
        descLabel.innerText = 'বিবরণ (ঐচ্ছিক)';
        descInput.required = false;
        descInput.placeholder = "লেনদেন সম্পর্কিত সংক্ষিপ্ত তথ্য...";
        descInput.style.borderColor = 'var(--border-color)';
    }
}

function handleTransactionSubmit(e) {
    e.preventDefault();
    
    if (!state.currentUser || (state.currentUser.role !== 'admin' && state.currentUser.role !== 'cashier')) {
        alert("শুধুমাত্র এডমিন এবং ক্যাশিয়ার লেনদেন এন্ট্রি করতে পারবেন!");
        return;
    }

    const type = document.getElementById('txType').value;
    const amount = parseFloat(document.getElementById('txAmount').value);
    const category = document.getElementById('txCategory').value;
    let mode = document.getElementById('txMode') ? document.getElementById('txMode').value : 'CASH';
    const date = document.getElementById('txDate').value;
    const desc = document.getElementById('txDescription').value;

    if (type === 'TRANSFER') {
        if (category === 'Transfer_Deposit') mode = 'CASH_TO_BANK';
        else if (category === 'Transfer_Withdrawal') mode = 'BANK_TO_CASH';
    }

    const newTx = {
        id: 'tx-custom-' + Date.now(),
        transaction_type: type,
        category: category,
        amount: amount,
        payment_mode: mode,
        description: desc,
        date: date,
        created_by: state.currentUser.role,
        created_at: new Date().toISOString()
    };

    state.transactions.unshift(newTx);
    saveState();
    
    document.getElementById('newTransactionForm').reset();
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('txDate').value = today;
    setTxFormType('INCOME');

    switchView('dashboard');
    alert(type === 'TRANSFER' ? "ব্যাংক স্থানান্তর লেনদেনটি সফলভাবে সম্পন্ন হয়েছে।" : "লেনদেনটি সফলভাবে সংরক্ষণ করা হয়েছে।");
}

// ── Cashier Bank Transfer Functions (Deposit & Withdrawal) ──
function setBankTransferMode(mode) {
    const hiddenMode = document.getElementById('btTransferMode');
    const depositBtn = document.getElementById('btModeDepositBtn');
    const withdrawBtn = document.getElementById('btModeWithdrawBtn');
    const noticeBox = document.getElementById('btNoticeBox');
    const descInput = document.getElementById('btDescription');
    const submitBtn = document.getElementById('btSubmitBtn');

    if (hiddenMode) hiddenMode.value = mode;

    if (mode === 'CASH_TO_BANK') {
        if (depositBtn) {
            depositBtn.className = 'btn btn-primary';
            depositBtn.style.background = '#0288d1';
            depositBtn.style.borderColor = '#0288d1';
            depositBtn.style.color = '#ffffff';
        }
        if (withdrawBtn) {
            withdrawBtn.className = 'btn btn-secondary';
            withdrawBtn.style.background = '';
            withdrawBtn.style.borderColor = '';
            withdrawBtn.style.color = '';
        }
        if (noticeBox) {
            noticeBox.style.background = '#e8f5e9';
            noticeBox.style.borderColor = '#c8e6c9';
            noticeBox.style.color = '#1b5e20';
            noticeBox.innerHTML = '<i class="fa-solid fa-circle-info"></i> <strong>হিসাবের লজিক:</strong> ব্যাংক জমা ➔ হাতে নগদ থেকে টাকা কমবে এবং সমপরিমাণ টাকা ব্যাংক হিসাবে যোগ হবে।';
        }
        if (descInput) descInput.placeholder = "যেমন: সোনালী ব্যাংক বরইতলী শাখায় জমা";
        if (submitBtn) {
            submitBtn.style.background = '#0288d1';
            submitBtn.style.borderColor = '#0288d1';
            submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> ব্যাংকে জমা সম্পন্ন করুন';
        }
    } else {
        if (withdrawBtn) {
            withdrawBtn.className = 'btn btn-primary';
            withdrawBtn.style.background = '#0288d1';
            withdrawBtn.style.borderColor = '#0288d1';
            withdrawBtn.style.color = '#ffffff';
        }
        if (depositBtn) {
            depositBtn.className = 'btn btn-secondary';
            depositBtn.style.background = '';
            depositBtn.style.borderColor = '';
            depositBtn.style.color = '';
        }
        if (noticeBox) {
            noticeBox.style.background = '#e1f5fe';
            noticeBox.style.borderColor = '#b3e5fc';
            noticeBox.style.color = '#01579b';
            noticeBox.innerHTML = '<i class="fa-solid fa-circle-info"></i> <strong>হিসাবের লজিক:</strong> ব্যাংক উত্তোলন ➔ ব্যাংক ব্যালেন্স থেকে টাকা কমবে এবং সমপরিমাণ টাকা হাতে নগদ তহবিলে যোগ হবে।';
        }
        if (descInput) descInput.placeholder = "যেমন: মসজিদ খরচের জন্য ব্যাংক থেকে উত্তোলন";
        if (submitBtn) {
            submitBtn.style.background = '#0277bd';
            submitBtn.style.borderColor = '#0277bd';
            submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> ব্যাংক থেকে উত্তোলন সম্পন্ন করুন';
        }
    }
}

function handleCashierBankTransferSubmit(e) {
    e.preventDefault();
    if (!state.currentUser || (state.currentUser.role !== 'cashier' && state.currentUser.role !== 'admin')) {
        alert("শুধুমাত্র ক্যাশিয়ার ও এডমিন এই লেনদেন এন্ট্রি করতে পারবেন!");
        return;
    }

    const mode = document.getElementById('btTransferMode').value || 'CASH_TO_BANK';
    const date = document.getElementById('btDate').value;
    const amount = parseFloat(document.getElementById('btAmount').value);
    const desc = document.getElementById('btDescription').value.trim();

    if (!amount || amount <= 0) {
        alert("অনুগ্রহ করে সঠিক টাকার পরিমাণ লিখুন!");
        return;
    }

    const isDeposit = (mode === 'CASH_TO_BANK');
    const category = isDeposit ? 'Transfer_Deposit' : 'Transfer_Withdrawal';

    const newTx = {
        id: 'tx-transfer-' + Date.now(),
        transaction_type: 'TRANSFER',
        category: category,
        amount: amount,
        payment_mode: mode,
        description: desc || (isDeposit ? 'হাতে নগদ থেকে ব্যাংক হিসাবে জমা' : 'ব্যাংক থেকে ক্যাশে উত্তোলন'),
        date: date,
        created_by: state.currentUser.role,
        created_at: new Date().toISOString()
    };

    state.transactions.unshift(newTx);
    saveState();
    refreshAppUI();

    document.getElementById('cashierBankTransferForm').reset();
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('btDate').value = today;
    setBankTransferMode('CASH_TO_BANK');

    if (isDeposit) {
        alert(`সফলভাবে ৳ ${formatCurrency(amount)} ব্যাংকে জমা করা হয়েছে।\n(লজিক: হাতে নগদ থেকে কমেছে এবং ব্যাংক ব্যালেন্সে যোগ হয়েছে)`);
    } else {
        alert(`সফলভাবে ৳ ${formatCurrency(amount)} ব্যাংক থেকে উত্তোলন করা হয়েছে।\n(লজিক: ব্যাংক থেকে কমেছে এবং হাতে নগদে যোগ হয়েছে)`);
    }
}

// ── Report Tab State ──
let currentReportTab = 'monthly';

function switchReportTab(tab) {
    currentReportTab = tab;
    ['monthly', 'quarterly', 'halfyearly', 'yearly', 'custom'].forEach(t => {
        const btn = document.getElementById('rpt-tab-' + t);
        const ctrl = document.getElementById('rpt-controls-' + t);
        if (btn) {
            btn.classList.toggle('active', t === tab);
            btn.style.background = '';
            btn.style.color = '';
        }
        if (ctrl) ctrl.style.display = 'none';
    });

    const activeCtrl = document.getElementById('rpt-controls-' + tab);
    if (activeCtrl) {
        activeCtrl.style.display = (tab === 'yearly') ? 'block' : 'flex';
    }

    const btnLabel = document.getElementById('printBtnLabel');
    if (btnLabel) {
        const labels = {
            monthly: 'মাসিক বিবরণী প্রিন্ট (A4)',
            quarterly: 'ত্রৈমাসিক বিবরণী প্রিন্ট (A4)',
            halfyearly: 'ছয় মাসিক বিবরণী প্রিন্ট (A4)',
            yearly: 'বার্ষিক বিবরণী প্রিন্ট (A4)',
            custom: 'কাস্টম বিবরণী প্রিন্ট (A4)'
        };
        btnLabel.textContent = labels[tab] || 'বিবরণী প্রিন্ট (A4)';
    }

    loadReports();
}

function getReportDateRange() {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    if (currentReportTab === 'monthly') {
        const m = parseInt(document.getElementById('reportMonth')?.value || (today.getMonth() + 1));
        const y = parseInt(document.getElementById('reportYear')?.value || today.getFullYear());
        const startStr = `${y}-${String(m).padStart(2, '0')}-01`;
        const lastDay = new Date(y, m, 0).getDate();
        const endStr = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        const MN = ['', 'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
        return { startDate: startStr, endDate: endStr, periodLabel: `${MN[m]} ${englishToBanglaNum(y.toString())} খ্রি:` };
    }

    if (currentReportTab === 'quarterly') {
        const q = parseInt(document.getElementById('reportQuarter')?.value || 1);
        const y = parseInt(document.getElementById('reportYearQ')?.value || today.getFullYear());
        const qMap = { 1: [1, 3], 2: [4, 6], 3: [7, 9], 4: [10, 12] };
        const qNames = { 1: '১ম ত্রৈমাসিক (জানুয়ারি–মার্চ)', 2: '২য় ত্রৈমাসিক (এপ্রিল–জুন)', 3: '৩য় ত্রৈমাসিক (জুলাই–সেপ্টেম্বর)', 4: '৪র্থ ত্রৈমাসিক (অক্টোবর–ডিসেম্বর)' };
        const startM = qMap[q][0];
        const endM = qMap[q][1];
        const startStr = `${y}-${String(startM).padStart(2, '0')}-01`;
        const lastDay = new Date(y, endM, 0).getDate();
        const endStr = `${y}-${String(endM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        return { startDate: startStr, endDate: endStr, periodLabel: `${qNames[q]} — ${englishToBanglaNum(y.toString())} খ্রি:` };
    }

    if (currentReportTab === 'halfyearly') {
        const h = parseInt(document.getElementById('reportHalfYear')?.value || 1);
        const y = parseInt(document.getElementById('reportYearH')?.value || today.getFullYear());
        const startM = h === 1 ? 1 : 7;
        const endM = h === 1 ? 6 : 12;
        const hNames = { 1: '১ম ষাণ্মাসিক (জানুয়ারি–জুন)', 2: '২য় ষাণ্মাসিক (জুলাই–ডিসেম্বর)' };
        const startStr = `${y}-${String(startM).padStart(2, '0')}-01`;
        const lastDay = new Date(y, endM, 0).getDate();
        const endStr = `${y}-${String(endM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        return { startDate: startStr, endDate: endStr, periodLabel: `${hNames[h]} — ${englishToBanglaNum(y.toString())} খ্রি:` };
    }

    if (currentReportTab === 'yearly') {
        const y = parseInt(document.getElementById('reportYearY')?.value || today.getFullYear());
        return { startDate: `${y}-01-01`, endDate: `${y}-12-31`, periodLabel: `বার্ষিক বিবরণী — ${englishToBanglaNum(y.toString())} খ্রি:` };
    }

    if (currentReportTab === 'custom') {
        let s = document.getElementById('reportCustomStartDate')?.value;
        let e = document.getElementById('reportCustomEndDate')?.value;
        if (!s) s = `${today.getFullYear()}-01-01`;
        if (!e) e = todayStr;
        const sBN = englishToBanglaNum(s);
        const eBN = englishToBanglaNum(e);
        return { startDate: s, endDate: e, periodLabel: `তারিখ: ${sBN} হতে ${eBN}` };
    }

    return { startDate: `${today.getFullYear()}-01-01`, endDate: todayStr, periodLabel: 'সময়কালের বিবরণী' };
}

// Report Ledger State
let reportLedgerFilter = 'ALL';
let reportMergeChanda = false;
let lastReportContext = { startDate: '', endDate: '', periodTxs: [], samajChandaTotal: 0, totalInc: 0, totalExp: 0, prevBal: 0, net: 0, closingBal: 0 };

function escapeRptHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function setReportLedgerFilter(filter) {
    reportLedgerFilter = filter || 'ALL';
    const wrap = document.getElementById('reportLedgerFilterTabs');
    if (wrap) {
        wrap.querySelectorAll('.rpt-lf-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-filter') === reportLedgerFilter);
        });
    }
    renderReportLedgerTable();
}

function toggleReportChandaMerge() {
    reportMergeChanda = !reportMergeChanda;
    const btn = document.getElementById('reportLedgerMergeBtn');
    if (btn) btn.classList.toggle('active', reportMergeChanda);
    renderReportLedgerTable();
}

function renderReportLedgerTable() {
    const tbody = document.getElementById('reportLedgerTableBody');
    if (!tbody) return;

    const q = (document.getElementById('reportLedgerSearch')?.value || '').trim().toLowerCase();
    const ctx = lastReportContext;
    let rows = [];

    if (reportMergeChanda && ctx.samajChandaTotal > 0) {
        rows.push({
            date: ctx.startDate,
            title: 'সমাজ চাঁদা (সকল সদস্যের একত্রিত আদায়)',
            category: 'সদস্য চাঁদা',
            mode: 'নগদ/ব্যাংক',
            type: 'INCOME',
            amount: ctx.samajChandaTotal,
            isMerged: true
        });
    }

    ctx.periodTxs.forEach(item => {
        if (reportMergeChanda && item.isMemberChanda && item.type === 'INCOME') return;
        rows.push(item);
    });

    rows = rows.filter(r => {
        if (reportLedgerFilter !== 'ALL' && r.type !== reportLedgerFilter) return false;
        if (q) {
            const hay = (r.title + ' ' + r.category + ' ' + r.mode + ' ' + r.date).toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    rows.sort((a, b) => {
        if (a.isMerged && !b.isMerged) return -1;
        if (!a.isMerged && b.isMerged) return 1;
        return (a.date || '').localeCompare(b.date || '');
    });

    const countEl = document.getElementById('reportLedgerCount');
    if (countEl) countEl.textContent = englishToBanglaNum(rows.length.toString()) + 'টি লেনদেন';

    const ezaEl = document.getElementById('reportLedgerEza');
    if (ezaEl) ezaEl.textContent = (ctx.prevBal < 0 ? '-' : '') + '৳ ' + formatCurrency(Math.abs(ctx.prevBal));
    const netMetaEl = document.getElementById('reportLedgerNet');
    if (netMetaEl) {
        netMetaEl.textContent = (ctx.net >= 0 ? '+' : '-') + '৳ ' + formatCurrency(Math.abs(ctx.net));
        netMetaEl.style.color = ctx.net >= 0 ? '#166534' : '#b91c1c';
    }
    const clsEl = document.getElementById('reportLedgerClosing');
    if (clsEl) clsEl.textContent = (ctx.closingBal < 0 ? '-' : '') + '৳ ' + formatCurrency(Math.abs(ctx.closingBal));

    let shownInc = 0, shownExp = 0;
    if (rows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="rpt-empty-cell"><i class="fa-regular fa-folder-open"></i> এই ফিল্টার বা সময়কালে কোনো লেনদেন পাওয়া যায়নি।</td></tr>';
    } else {
        tbody.innerHTML = rows.map((r, idx) => {
            const isInc = r.type === 'INCOME';
            if (isInc) shownInc += r.amount; else shownExp += r.amount;
            const sl = englishToBanglaNum(String(idx + 1).padStart(2, '0'));
            const dt = formatShortDateBN(r.date) || '—';
            const modeClass = r.mode === 'ব্যাংক' ? 'rpt-mode-bank' : (r.mode === 'নগদ/ব্যাংক' ? 'rpt-mode-mix' : 'rpt-mode-cash');
            const subCat = (r.category && r.category !== r.title) ? `<span class="rpt-cat-chip">${escapeRptHtml(r.category)}</span>` : '';
            return `<tr class="${r.isMerged ? 'rpt-row-merged' : ''}">`,
                `<td class="col-sl">${sl}</td><td class="col-date">${escapeRptHtml(dt)}</td><td class="col-desc"><div class="rpt-desc-main">${escapeRptHtml(r.title)}</div>${subCat}</td><td class="col-mode"><span class="rpt-badge ${modeClass}">${escapeRptHtml(r.mode)}</span></td><td class="col-type"><span class="rpt-badge ${isInc ? 'rpt-type-inc' : 'rpt-type-exp'}">${isInc ? 'আয়' : 'ব্যয়'}</span></td><td class="col-amt rpt-amt-inc">${isInc ? '৳ ' + formatCurrency(r.amount) : '—'}</td><td class="col-amt rpt-amt-exp">${!isInc ? '৳ ' + formatCurrency(r.amount) : '—'}</td></tr>`;
        }).join('');
    }

    const totIncEl = document.getElementById('reportLedgerTotalInc');
    if (totIncEl) totIncEl.textContent = '৳ ' + formatCurrency(shownInc);
    const totExpEl = document.getElementById('reportLedgerTotalExp');
    if (totExpEl) totExpEl.textContent = '৳ ' + formatCurrency(shownExp);
}

// Reports Loader
function loadReports() {
    const { startDate, endDate, periodLabel } = getReportDateRange();
    const periodBadge = document.getElementById('rptActivePeriodBadge');
    if (periodBadge) {
        const span = periodBadge.querySelector('span');
        if (span) span.textContent = periodLabel || 'চলতি মাস';
    }

    let totalInc = 0, totalExp = 0, prevInc = 0, prevExp = 0;
    let bankBal = parseFloat(state.settings.initial_bank_balance || 0);
    const breakdown = {};
    let totalSamajChanda = 0;
    const periodTxs = [];

    state.transactions.forEach(tx => {
        const txDate = tx.date;
        const val = parseFloat(tx.amount || 0);
        const pm = (tx.payment_mode || tx.payment_method || 'CASH').toUpperCase();
        if (txDate <= endDate) {
            if (tx.transaction_type === 'TRANSFER') {
                if (pm === 'CASH_TO_BANK') bankBal += val;
                else if (pm === 'BANK_TO_CASH') bankBal -= val;
            } else if (pm === 'BANK') {
                bankBal += tx.transaction_type === 'INCOME' ? val : -val;
            }
        }

        if (txDate < startDate) {
            if (tx.transaction_type === 'INCOME') prevInc += val;
            else if (tx.transaction_type === 'EXPENSE') prevExp += val;
            return;
        }

        const inPeriod = (txDate >= startDate && txDate <= endDate);
        if (!inPeriod) return;

        const methodLabel = pm === 'BANK' ? 'ব্যাংক' : 'নগদ';

        if (tx.transaction_type === 'INCOME') {
            totalInc += val;
            const isMemberChanda = (tx.member_id && state.members.some(m => m.id === tx.member_id)) ||
                                   tx.category === 'সদস্য চাঁদা' ||
                                   tx.category === 'মাসিক চাঁদা' ||
                                   tx.is_member_fee;
            const catLabel = CATEGORIES_BN[tx.category] || tx.category || 'অন্যান্য আয়';
            const title = tx.description || tx.donor_name || catLabel;
            periodTxs.push({
                date: txDate,
                title,
                category: isMemberChanda ? 'সদস্য চাঁদা' : catLabel,
                mode: methodLabel,
                type: 'INCOME',
                amount: val,
                isMemberChanda: !!isMemberChanda
            });
            if (isMemberChanda) {
                totalSamajChanda += val;
            } else {
                const key = tx.category || 'other';
                if (!breakdown[key]) breakdown[key] = { amount: 0, type: 'INCOME' };
                breakdown[key].amount += val;
            }
        } else if (tx.transaction_type === 'EXPENSE') {
            totalExp += val;
            const key = tx.category || 'other';
            const catLabel = CATEGORIES_BN[key] || key || 'অন্যান্য ব্যয়';
            const title = tx.description || catLabel;
            periodTxs.push({
                date: txDate,
                title,
                category: catLabel,
                mode: methodLabel,
                type: 'EXPENSE',
                amount: val,
                isMemberChanda: false
            });
            if (!breakdown[key]) breakdown[key] = { amount: 0, type: 'EXPENSE' };
            breakdown[key].amount += val;
        }
    });

    if (totalSamajChanda > 0) {
        breakdown['সমাজ চাঁদা (সকল সদস্য)'] = { amount: totalSamajChanda, type: 'INCOME' };
    }

    const net = totalInc - totalExp;
    const prevBal = parseFloat(state.settings.initial_bank_balance || 0) + parseFloat(state.settings.initial_cash_balance || 0) + prevInc - prevExp;
    const closingBal = prevBal + net;

    document.getElementById('reportTotalIncome').innerText = formatCurrency(totalInc);
    document.getElementById('reportTotalExpense').innerText = formatCurrency(totalExp);
    const bankEl = document.getElementById('reportBankBalance');
    if (bankEl) bankEl.innerText = formatCurrency(Math.max(0, bankBal));
    const netEl = document.getElementById('reportNetBalance');
    if (netEl) {
        netEl.innerText = (net >= 0 ? '+' : '-') + '৳ ' + formatCurrency(Math.abs(net));
        netEl.style.color = net >= 0 ? '#0b4528' : '#b91c1c';
    }

    const incList = document.getElementById('categoryBreakdownIncomeList');
    const expList = document.getElementById('categoryBreakdownExpenseList');
    if (incList && expList) {
        const sorted = Object.keys(breakdown).sort((a, b) => breakdown[b].amount - breakdown[a].amount);
        const incItems = sorted.filter(k => breakdown[k].type === 'INCOME');
        const expItems = sorted.filter(k => breakdown[k].type === 'EXPENSE');

        const incCountEl = document.getElementById('rptIncCount');
        const expCountEl = document.getElementById('rptExpCount');
        if (incCountEl) incCountEl.textContent = englishToBanglaNum(incItems.length.toString()) + 'টি খাত';
        if (expCountEl) expCountEl.textContent = englishToBanglaNum(expItems.length.toString()) + 'টি খাত';

        const incTotEl = document.getElementById('categoryBreakdownIncomeTotal');
        const expTotEl = document.getElementById('categoryBreakdownExpenseTotal');
        if (incTotEl) incTotEl.textContent = '৳ ' + formatCurrency(totalInc);
        if (expTotEl) expTotEl.textContent = '৳ ' + formatCurrency(totalExp);

        const buildRows = (items, total, isInc) => {
            if (!items.length) {
                return `<tr><td colspan="4" class="rpt-empty-cell">${isInc ? 'কোনো আয়ের তথ্য নেই' : 'কোনো ব্যয়ের তথ্য নেই'}</td></tr>`;
            }
            return items.map((cat, idx) => {
                const amt = breakdown[cat].amount;
                const pct = total > 0 ? (amt / total) * 100 : 0;
                const pctStr = englishToBanglaNum(pct.toFixed(pct >= 10 || pct === 0 ? 0 : 1)) + '%';
                const sl = englishToBanglaNum(String(idx + 1).padStart(2, '0'));
                const label = escapeRptHtml(CATEGORIES_BN[cat] || cat);
                return `<tr><td class="col-sl">${sl}</td><td class="col-desc"><div class="rpt-cat-name">${label}</div><div class="rpt-mini-track"><div class="rpt-mini-fill ${isInc ? 'inc' : 'exp'}" style="width:${Math.min(100, pct).toFixed(1)}%"></div></div></td><td class="col-pct">${pctStr}</td><td class="col-amt ${isInc ? 'rpt-amt-inc' : 'rpt-amt-exp'}">${isInc ? '+' : '-'}৳ ${formatCurrency(amt)}</td></tr>`;
            }).join('');
        };

        incList.innerHTML = buildRows(incItems, totalInc, true);
        expList.innerHTML = buildRows(expItems, totalExp, false);
    }

    lastReportContext = { startDate, endDate, periodTxs, samajChandaTotal: totalSamajChanda, totalInc, totalExp, prevBal, net, closingBal };
    renderReportLedgerTable();
}

// Universal Professional Pad Header Generator for All Reports
function getPadHeaderHTML(reportTitle, periodLabel = '', refSuffix = '', customDate = '', rightBadgeHtml = '') {

    const mosqueName = state.settings.mosque_name || state.settings.mosqueName || (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS.mosque_name : 'পূর্ব মোহাজের পাড়া জামে মসজিদ');
    let rawAddress = state.settings.mosque_address || state.settings.address || (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS.mosque_address : 'বরইতলী, চকরিয়া, কক্সবাজার।');
    
    let estYear = state.settings.established_year || state.settings.est_year || '';
    let memoPrefix = state.settings.memo_prefix || 'পুমোপাজাম/২০২৬/';
    const logoSrc = state.settings.logo_base64 || state.settings.logoData || '';
    
    let formattedAddress = rawAddress;
    if (rawAddress.includes('স্থাপিত:')) {
        const parts = rawAddress.split('|');
        if (parts.length > 0 && !estYear) {
            estYear = parts[0].replace('স্থাপিত:', '').trim();
        }
        if (parts.length > 1) {
            formattedAddress = parts.slice(1).join('|').replace('ঠিকানা:', '').trim();
        }
    }
    if (!estYear) estYear = '১৯৯৬ খ্রি.';

    const printDate = customDate || new Date().toLocaleDateString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric' });
    const fullRefNo = refSuffix ? (refSuffix.startsWith('সূত্র:') ? refSuffix : `সূত্র: ${memoPrefix}${refSuffix}`) : `সূত্র: ${memoPrefix}নথী-${englishToBanglaNum(new Date().getFullYear().toString())}`;

    return `
    <div class="official-pad-header">
        <div class="pad-top-row">
            <div class="pad-logo-wrapper">
                ${logoSrc ? `<img src="${logoSrc}" alt="Logo">` : `<div class="pad-logo-fallback"><i class="fa-solid fa-mosque"></i></div>`}
            </div>
            <div class="pad-title-wrapper">
                <h1 class="pad-institution-name">${mosqueName}</h1>
                <div class="pad-subtitle-info">
                    ${estYear ? `<span><strong>স্থাপিত:</strong> ${estYear}</span>` : ''}
                    ${estYear && formattedAddress ? `<span class="pad-dot-sep">|</span>` : ''}
                    ${formattedAddress ? `<span><strong>ঠিকানা:</strong> ${formattedAddress}</span>` : ''}
                </div>
            </div>
            ${rightBadgeHtml ? `<div class="pad-right-badge">${rightBadgeHtml}</div>` : ''}
        </div>
        <div class="pad-divider-line"></div>
        <div class="pad-subbar-row">
            <div class="pad-memo-ref">${fullRefNo}</div>
            <div class="pad-publish-date"><strong>প্রকাশ তারিখ:</strong> ${printDate}</div>
        </div>
        ${reportTitle ? `
        <div class="pad-report-title-wrapper">
            <h2 class="pad-report-main-title">${reportTitle}</h2>
            ${periodLabel ? `<div class="pad-report-period">${periodLabel}</div>` : ''}
        </div>` : ''}
    </div>
    `;
}

function getPadCSS() {
    return `
    .official-pad-header { width: 100%; margin-bottom: 12px; font-family: 'Hind Siliguri', 'Noto Sans Bengali', 'SolaimanLipi', Arial, sans-serif; }
    .pad-top-row { display: flex; align-items: center; justify-content: center; position: relative; padding-bottom: 6px; min-height: 75px; }
    .pad-logo-wrapper { position: absolute; left: 0; top: 0; width: 72px; height: 72px; border-radius: 50%; background: #ffffff; border: 1.5px solid #0f5132; box-shadow: 0 2px 6px rgba(0,0,0,0.1); display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 3px; }
    .pad-logo-wrapper img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; }
    .pad-logo-fallback { font-size: 32px; color: #0f5132; }
    .pad-title-wrapper { text-align: center; flex: 1; padding: 0 112px; }
    .pad-right-badge { position: absolute; right: 0; top: 50%; transform: translateY(-50%); text-align: right; }
    .pad-institution-name { font-size: 23px; font-weight: 800; color: #000; margin-bottom: 3px; letter-spacing: 0.3px; line-height: 1.25; }
    .pad-subtitle-info { font-size: 12px; color: #333; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; }
    .pad-dot-sep { color: #0f5132; font-weight: 800; }
    .pad-divider-line { border-bottom: 3px double #000; margin-top: 6px; margin-bottom: 6px; }
    .pad-memo-ref { text-align: left; }
    .pad-publish-date { text-align: right; }
    .pad-subbar-row { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #111; margin-top: 4px; margin-bottom: 14px; padding: 0 2px; font-weight: 600; }
    .pad-report-title-wrapper { text-align: center; margin-bottom: 15px; }
    .pad-report-main-title { display: inline-block; font-size: 16px; font-weight: 800; color: #000; background: #f4faf6; border: 1.5px solid #0f5132; padding: 3px 20px; border-radius: 20px; letter-spacing: 0.3px; }
    .pad-report-period { font-size: 13px; font-weight: 700; color: #111; margin-top: 4px; }
    `;
}

    

function generateAdvancedPrintReport() {
    const { startDate, endDate, periodLabel } = getReportDateRange();

    let totalInc = 0, totalExp = 0, prevInc = 0, prevExp = 0;
    let bankBal = parseFloat(state.settings.initial_bank_balance || 0);
    let cashBal = parseFloat(state.settings.initial_cash_balance || 0);
    let totalSamajChanda = 0;
    const rawIncList = [];
    const expList = [];

    state.transactions.forEach(tx => {
        const txDate = tx.date;
        const val = parseFloat(tx.amount || 0);
        const pm = (tx.payment_mode || tx.payment_method || 'CASH').toUpperCase();
        
        const inPeriod = (txDate >= startDate && txDate <= endDate);
        const before = (txDate < startDate);

        if (txDate <= endDate) {
            if (tx.transaction_type === 'TRANSFER') {
                if (pm === 'CASH_TO_BANK') {
                    bankBal += val;
                    cashBal -= val;
                } else if (pm === 'BANK_TO_CASH') {
                    bankBal -= val;
                    cashBal += val;
                }
            } else if (pm === 'BANK') {
                bankBal += tx.transaction_type === 'INCOME' ? val : -val;
            } else {
                cashBal += tx.transaction_type === 'INCOME' ? val : -val;
            }
        }

        if (before) { 
            if (tx.transaction_type === 'INCOME') prevInc += val; 
            else if (tx.transaction_type === 'EXPENSE') prevExp += val; 
        }

        if (!inPeriod) return;

        if (tx.transaction_type === 'INCOME') { 
            totalInc += val; 
            const isMemberChanda = (tx.member_id && state.members.some(m => m.id === tx.member_id)) || 
                                   tx.category === 'সদস্য চাঁদা' || 
                                   tx.category === 'মাসিক চাঁদা' || 
                                   tx.is_member_fee;

            if (isMemberChanda) {
                totalSamajChanda += val;
            } else {
                const desc = tx.description || tx.donor_name || CATEGORIES_BN[tx.category] || tx.category || 'অন্যান্য আয়';
                const method = pm === 'BANK' ? 'ব্যাংক' : 'নগদ';
                rawIncList.push({ date: tx.date, description: desc, amount: val, method }); 
            }
        } else if (tx.transaction_type === 'EXPENSE') { 
            totalExp += val; 
            const desc = tx.description || CATEGORIES_BN[tx.category] || tx.category || 'অন্যান্য ব্যয়';
            const method = pm === 'BANK' ? 'ব্যাংক' : 'নগদ';
            expList.push({ date: tx.date, description: desc, amount: val, method }); 
        }
    });

    const incList = [];
    if (totalSamajChanda > 0) {
        incList.push({
            date: startDate,
            description: 'সমাজ চাঁদা (সকল সদস্যের একত্রিত আদায়)',
            amount: totalSamajChanda,
            method: 'নগদ/ব্যাংক'
        });
    }

    rawIncList.sort((a, b) => new Date(a.date) - new Date(b.date));
    incList.push(...rawIncList);

    expList.sort((a, b) => new Date(a.date) - new Date(b.date));

    const net = totalInc - totalExp;
    const prevBal = parseFloat(state.settings.initial_bank_balance || 0) + parseFloat(state.settings.initial_cash_balance || 0) + prevInc - prevExp;
    const closingBal = prevBal + net;
    const maxRows = Math.max(incList.length, expList.length);

    let tRows = '';
    for (let i = 0; i < maxRows; i++) {
        const inc = incList[i], exp = expList[i];
        tRows += `<tr>
            <td>${inc ? formatShortDateBN(inc.date) : ''}</td>
            <td style="text-align:left; font-weight: ${inc && inc.description.includes('সমাজ চাঁদা') ? 'bold' : 'normal'};">${inc ? inc.description : ''}</td>
            <td style="text-align:center;">${inc ? inc.method : ''}</td>
            <td style="text-align:right; font-weight: ${inc && inc.description.includes('সমাজ চাঁদা') ? 'bold' : 'normal'};">${inc ? '৳ '+englishToBanglaNum(inc.amount.toFixed(2)) : ''}</td>
            <td style="background:#ccc;width:3px;padding:0;border-top:1px solid #555;border-bottom:1px solid #555;border-left:none;border-right:none;"></td>
            <td>${exp ? formatShortDateBN(exp.date) : ''}</td>
            <td style="text-align:left;">${exp ? exp.description : ''}</td>
            <td style="text-align:center;">${exp ? exp.method : ''}</td>
            <td style="text-align:right;">${exp ? '৳ '+englishToBanglaNum(exp.amount.toFixed(2)) : ''}</td>
        </tr>`;
    }
    if (!maxRows) tRows = '<tr><td colspan="9" style="text-align:center;padding:20px;color:#888;">এই সময়কালে কোনো আর্থিক লেনদেন সম্পন্ন হয়নি।</td></tr>';

const mosqueN = state.settings.mosque_name || state.settings.mosqueName || DEFAULT_SETTINGS.mosque_name || 'মসজিদের নাম';

    const pw = window.open('', '_blank', 'width=960,height=720');
    if (!pw) { alert('পপ-আপ ব্লক হয়েছে। অনুগ্রহ করে ব্রাউজারে পপ-আপ অনুমতি দিন।'); return; }

    pw.document.write(`<!DOCTYPE html><html lang="bn"><head><meta charset="UTF-8">
<title>${mosqueN} - ${periodLabel}</title>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box;}
body{font-family:'Hind Siliguri','Noto Sans Bengali','SolaimanLipi',Arial,sans-serif;font-size:12px;color:#000;background:#fff;}
@page{size:A4;margin:12mm 12mm 15mm 12mm;}
${getPadCSS()}
.sstrip{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px;}
.sb{border:1px solid #ccc;border-radius:6px;padding:8px 6px;text-align:center;}
.sb .sl{font-size:10px;color:#666;margin-bottom:3px;}
.sb .sv{font-size:13px;font-weight:800;}
.sb.inc{border-color:#2e7d32;background:#f1f8f1;}
.sb.exp{border-color:#b71c1c;background:#fff5f5;}
.sb.bnk{border-color:#1565c0;background:#f0f6ff;}
.sb.net{border-color:#6a1b9a;background:#faf0ff;}
.ezarow{background:#fffde7;border:1px dashed #f9a825;border-radius:6px;padding:7px 12px;margin-bottom:12px;font-size:11px;display:flex;justify-content:space-between;align-items:center;}
table{width:100%;border-collapse:collapse;margin-bottom:14px;}
th,td{border:1px solid #555;padding:5px 4px;vertical-align:middle;}
thead tr:first-child{background:#fff;}
thead tr:last-child th{background:#f5f5f5;font-size:11px;}
.inc-head{background:#c8e6c9!important;}
.exp-head{background:#ffcdd2!important;}
tbody tr:nth-child(even){background:#f9f9f9;}
.tfrow td{background:#e0e0e0;font-weight:800;font-size:12px;}
.bnksec{border:1px solid #1565c0;border-radius:6px;background:#f0f6ff;padding:10px 14px;margin-bottom:14px;}
.bnksec h4{font-size:12px;font-weight:800;color:#1565c0;margin-bottom:6px;border-bottom:1px solid #90caf9;padding-bottom:4px;}
.br{display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;}
.clsbox{background:#f3e5f5;border:2px solid #6a1b9a;border-radius:8px;padding:10px 14px;margin-bottom:18px;display:flex;justify-content:space-between;align-items:center;}
.sigs{display:flex;justify-content:space-between;margin-top:35px;}
.sig{text-align:center;width:150px;border-top:1px solid #000;padding-top:5px;font-size:11px;font-weight:700;}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}
</style></head><body>
${getPadHeaderHTML('আয়-ব্যয় বিবরণী', periodLabel, 'আয়-ব্যয়/' + englishToBanglaNum(startDate.substring(0,4)))}
<div class="sstrip">
<div class="sb inc"><div class="sl">মোট আয়</div><div class="sv">৳ ${englishToBanglaNum(totalInc.toFixed(2))}</div></div>
<div class="sb exp"><div class="sl">মোট ব্যয়</div><div class="sv">৳ ${englishToBanglaNum(totalExp.toFixed(2))}</div></div>
<div class="sb bnk"><div class="sl">ব্যাংক জমা</div><div class="sv">৳ ${englishToBanglaNum(Math.max(0,bankBal).toFixed(2))}</div></div>
<div class="sb net"><div class="sl">নিট উদ্বৃত্ত</div><div class="sv" style="color:${net>=0?'#2e7d32':'#b71c1c'};">${net>=0?'+':'-'}৳ ${englishToBanglaNum(Math.abs(net).toFixed(2))}</div></div>
</div>
<div class="ezarow"><span>পূর্ববর্তী জের (ঈজা):</span><span>৳ ${englishToBanglaNum(prevBal.toFixed(2))}</span></div>
<table>
<thead>
<tr><th colspan="4" class="inc-head" style="font-size:12px;font-weight:800;text-align:center;border-bottom:2px solid #2e7d32;">আয় (Income)</th><th style="background:#ccc;width:3px;padding:0;"></th><th colspan="4" class="exp-head" style="font-size:12px;font-weight:800;text-align:center;border-bottom:2px solid #c62828;">ব্যয় (Expense)</th></tr>
<tr><th style="width:9%;text-align:center;">তারিখ</th><th style="width:21%;text-align:left;">বিবরণ</th><th style="width:7%;text-align:center;">মাধ্যম</th><th style="width:10%;text-align:right;">পরিমাণ</th><th style="width:2%;background:#ccc;padding:0;"></th><th style="width:9%;text-align:center;">তারিখ</th><th style="width:21%;text-align:left;">বিবরণ</th><th style="width:7%;text-align:center;">মাধ্যম</th><th style="width:10%;text-align:right;">পরিমাণ</th></tr>
</thead>
<tbody>${tRows}</tbody>
<tfoot><tr class="tfrow"><td colspan="3" style="text-align:right;border:1px solid #555;">সর্বমোট আয়</td><td style="text-align:right;border:1px solid #555;color:#1b5e20;">৳ ${englishToBanglaNum(totalInc.toFixed(2))}</td><td style="background:#bbb;padding:0;"></td><td colspan="3" style="text-align:right;border:1px solid #555;">সর্বমোট ব্যয়</td><td style="text-align:right;border:1px solid #555;color:#b71c1c;">৳ ${englishToBanglaNum(totalExp.toFixed(2))}</td></tr></tfoot>
</table>
<div class="bnksec">
<h4>&#127974; ব্যাংক ও নগদ হিসাব সারসংক্ষেপ</h4>
<div class="br"><span>প্রাথমিক ব্যাংক ব্যালেন্স:</span><span>৳ ${englishToBanglaNum(parseFloat(state.settings.initial_bank_balance||0).toFixed(2))}</span></div>
<div class="br"><span>সমাপনী ব্যাংক জমা:</span><span style="font-weight:700;color:#1565c0;">${bankBal < 0 ? '-' : ''}৳ ${englishToBanglaNum(Math.abs(bankBal).toFixed(2))}</span></div>
<div class="br"><span>সমাপনী হাতে নগদ:</span><span style="font-weight:700;color:${cashBal < 0 ? '#b71c1c' : '#e65100'};">${cashBal < 0 ? '-' : ''}৳ ${englishToBanglaNum(Math.abs(cashBal).toFixed(2))}</span></div>
</div>
<div class="clsbox"><span style="font-size:12px;font-weight:700;color:#4a148c;">সমাপ্তি উদ্বৃত্ত (Closing Balance):</span><span style="font-size:16px;font-weight:900;color:${closingBal>=0?'#4a148c':'#b71c1c'};">${closingBal>=0?'':'-'}৳ ${englishToBanglaNum(Math.abs(closingBal).toFixed(2))}</span></div>
<div class="sigs"><div class="sig">কোষাধ্যক্ষ</div><div class="sig">সাধারণ সম্পাদক</div><div class="sig">সভাপতি</div></div>
</body></html>`);
    pw.document.close(); pw.focus(); setTimeout(() => pw.print(), 900);
}

// ================== COMMITTEE & WAIVER ADDITIONS ==================

// Render Managing Committee list in Admin Settings Editor
function renderAdminCommitteeEditor() {
    const listContainer = document.getElementById('adminCommitteeList');
    if (!listContainer) return;
    listContainer.innerHTML = '';

    state.committee.forEach(m => {
        const item = document.createElement('div');
        item.style.display = 'flex';
        item.style.justifyContent = 'space-between';
        item.style.alignItems = 'center';
        item.style.padding = '8px';
        item.style.border = '1px solid var(--border-color)';
        item.style.borderRadius = '8px';
        item.style.background = 'var(--bg-color)';
        item.style.fontSize = '12px';

        const imgTag = m.photo ? `<img src="${m.photo}" style="width: 32px; height: 32px; border-radius: 50%; object-fit: cover; margin-right: 8px;">` : `<div style="width: 32px; height: 32px; border-radius: 50%; background: rgba(15, 81, 50, 0.14); color: var(--primary-color); display: flex; align-items: center; justify-content: center; font-size: 14px; margin-right: 8px;"><i class="fa-solid fa-user-tie"></i></div>`;

        item.innerHTML = `
            <div style="display: flex; align-items: center;">
                ${imgTag}
                <div>
                    <strong>${m.name}</strong> <span style="font-size: 10px; color: var(--primary-color); font-weight: bold; background: rgba(15, 81, 50, 0.12); padding: 1px 6px; border-radius: 12px; margin-left: 5px;">${m.designation}</span>
                    <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">
                        <i class="fa-solid fa-phone" style="font-size: 9px;"></i> ${englishToBanglaNum(m.phone)}
                    </div>
                </div>
            </div>
            <div style="display: flex; gap: 6px;">
                <button onclick="editCommitteeMember('${m.id}')" style="border: none; background: transparent; color: var(--primary-color); cursor: pointer; padding: 4px;" title="সম্পাদনা করুন">
                    <i class="fa-solid fa-pen-to-square"></i>
                </button>
                <button onclick="deleteCommitteeMember('${m.id}')" style="border: none; background: transparent; color: var(--danger-color); cursor: pointer; padding: 4px;" title="মুছে ফেলুন">
                    <i class="fa-solid fa-trash-can"></i>
                </button>
            </div>
        `;
        listContainer.appendChild(item);
    });
}

// Add/Edit Committee Member & Sync with Mosque Member List
function handleAddCommitteeSubmit(e) {
    try {
        e.preventDefault();
        
        if (!state.currentUser || (state.currentUser.role !== 'admin' && state.currentUser.role !== 'secretary' && state.currentUser.role !== 'cashier')) {
            alert("শুধুমাত্র এডমিন, সম্পাদক ও ক্যাশিয়ার পরিচালনা কমিটির তথ্য আপডেট করতে পারবেন!");
            return;
        }

        // Safety nets: ensure arrays exist
        if (!Array.isArray(state.committee)) state.committee = [];
        if (!Array.isArray(state.members)) state.members = [];
        if (!Array.isArray(state.subscriptions)) state.subscriptions = [];

        const editId = document.getElementById('editCommId').value;
        const name = document.getElementById('commName').value.trim();
        const designation = document.getElementById('commDesignation').value.trim();
        const category = document.getElementById('commCategory') ? document.getElementById('commCategory').value : 'Executive';
        const phone = document.getElementById('commPhone').value.trim();

        if (editId) {
            // Editing Mode
            const commMember = state.committee.find(m => m && m.id && m.id.toString() === editId.toString());
            if (commMember) {
                // Find linked general member by linked member_id or phone matching (safely toString)
                let genMember = state.members.find(m => 
                    m && ((commMember.member_id && m.id && m.id.toString() === commMember.member_id.toString()) || 
                    (m.phone && m.phone === commMember.phone))
                );
                
                commMember.name = name;
                commMember.designation = designation;
                commMember.category = category;
                commMember.phone = phone;
                if (uploadedCommPhotoBase64) commMember.photo = uploadedCommPhotoBase64;
                
                if (genMember) {
                    genMember.name = name;
                    genMember.phone = phone;
                }
                alert("পরিচালনা কমিটির সদস্যের তথ্য সফলভাবে হালনাগাদ করা হয়েছে।");
            }
        } else {
            // Adding Mode
            const phoneExists = state.members.some(m => m && m.phone && m.phone === phone);
            let linkedMemberId = '';

            if (!phoneExists) {
                // Auto add to general members list with guaranteed unique ID
                linkedMemberId = 'member-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
                const newGenMember = {
                    id: linkedMemberId,
                    name: name,
                    phone: phone,
                    address: category === 'Sardar' ? 'সমাজ সর্দার' : 'পরিচালনা কমিটি',
                    member_type: 'General',
                    monthly_fee: 150,
                    status: 'Active',
                    join_date: new Date().toISOString().split('T')[0],
                    opening_arrears: 0
                };
                state.members.push(newGenMember);

                // Push initial subscription for the current month
                const now = new Date();
                const currentMonth = now.getMonth() + 1;
                const currentYear = now.getFullYear();
                state.subscriptions.push({
                    id: `sub-${linkedMemberId}-${currentYear}-${currentMonth}`,
                    member_id: linkedMemberId,
                    year: currentYear,
                    month: currentMonth,
                    amount_paid: 0,
                    due_amount: 150,
                    status: 'Unpaid',
                    last_payment_date: ''
                });
            } else {
                // If already exists in general members, link them and update name
                const existingGen = state.members.find(m => m && m.phone && m.phone === phone);
                linkedMemberId = existingGen.id;
                existingGen.name = name;
            }

            const newCommMember = {
                id: Date.now().toString(),
                name: name,
                designation: designation,
                category: category,
                phone: phone,
                photo: uploadedCommPhotoBase64,
                member_id: linkedMemberId
            };
            state.committee.push(newCommMember);
            alert("কমিটি/সর্দারের তথ্য সফলভাবে যোগ করা হয়েছে এবং সাধারণ সদস্য তালিকায় সিঙ্ক করা হয়েছে।");
        }

        saveState();
        cancelCommitteeEdit();
        renderAdminCommitteeEditor();
        renderCommitteeDashboard();
        renderCommitteeView();
        refreshAppUI(); // Re-render general members list and statistics immediately!
    } catch (err) {
        console.error("Error adding committee member: ", err);
        alert("কমিটির তথ্য সেভ করার সময় একটি ত্রুটি হয়েছে। ದয়া করে আবার চেষ্টা করুন।\nError Details: " + err.message);
    }
}

// Edit Committee Member Form Loader
function editCommitteeMember(id) {
    const m = state.committee.find(member => member.id.toString() === id.toString());
    if (!m) return;

    document.getElementById('editCommId').value = m.id;
    document.getElementById('commName').value = m.name;
    document.getElementById('commDesignation').value = m.designation;
    if (document.getElementById('commCategory')) {
        document.getElementById('commCategory').value = m.category || 'Executive';
    }
    document.getElementById('commPhone').value = m.phone;

    // Show preview of existing photo if any
    const previewImg = document.getElementById('commPreviewImg');
    const previewContainer = document.getElementById('commPhotoPreview');
    if (m.photo) {
        previewImg.src = m.photo;
        previewContainer.style.display = 'block';
        uploadedCommPhotoBase64 = m.photo;
    } else {
        previewImg.src = '';
        previewContainer.style.display = 'none';
        uploadedCommPhotoBase64 = '';
    }

    // Change submit button text and show cancel button
    document.getElementById('commSubmitBtn').innerText = 'হালনাগাদ করুন';
    document.getElementById('commCancelBtn').style.display = 'block';

    const formEl = document.getElementById('addCommitteeForm');
    if (formEl) formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const nameInput = document.getElementById('commName');
    if (nameInput) nameInput.focus();
}

// Cancel Committee Edit mode
function cancelCommitteeEdit() {
    document.getElementById('editCommId').value = '';
    document.getElementById('addCommitteeForm').reset();
    uploadedCommPhotoBase64 = '';
    document.getElementById('commPhotoPreview').style.display = 'none';

    document.getElementById('commSubmitBtn').innerText = 'কমিটিতে যোগ করুন';
    document.getElementById('commCancelBtn').style.display = 'none';
}

// Delete Committee Member (Admin Only)
function deleteCommitteeMember(id) {
    if (!state.currentUser || state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিনের অনুমতিতে পরিচালনা কমিটি থেকে সদস্য বাদ দেওয়া যাবে!");
        return;
    }
    if (!confirm("আপনি কি নিশ্চিতভাবে এই সদস্যকে পরিচালনা কমিটি থেকে বাদ দিতে চান?")) return;
    
    state.committee = state.committee.filter(m => m.id.toString() !== id.toString());
    saveState({ allowDeletion: true });
    
    renderAdminCommitteeEditor();
    renderCommitteeDashboard();
    renderCommitteeView();
}

// Filter & Render Public Committee View
let currentCommFilter = 'executive';

function filterCommitteeCategory(cat) {
    currentCommFilter = cat;
    document.querySelectorAll('.comm-tab-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.style.background = 'transparent';
        btn.style.color = 'var(--text-main)';
    });
    const activeBtn = document.getElementById(`commTab${cat.charAt(0).toUpperCase() + cat.slice(1)}`);
    if (activeBtn) {
        activeBtn.classList.add('active');
        activeBtn.style.background = 'var(--primary-color)';
        activeBtn.style.color = 'white';
    }
    renderCommitteeView();
}

function scrollToCommitteeAdmin() {
    if (state.currentUser && state.currentUser.role === 'admin' && typeof switchAdminSettingsTab === 'function') {
        switchAdminSettingsTab('institution-settings');
    }
    const adminSec = document.getElementById('adminCommitteeSection');
    if (adminSec) {
        if (state.currentUser && (state.currentUser.role === 'admin' || state.currentUser.role === 'secretary' || state.currentUser.role === 'cashier')) {
            adminSec.style.display = 'block';
            if (typeof renderAdminCommitteeEditor === 'function') renderAdminCommitteeEditor();
        }
        adminSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        adminSec.style.boxShadow = '0 0 0 3px rgba(25, 135, 84, 0.35)';
        setTimeout(() => { adminSec.style.boxShadow = ''; }, 1600);
    }
}

function renderCommitteeView() {
    const grid = document.getElementById('committeeViewGrid');
    const adminBtnContainer = document.getElementById('committeeAdminAddBtnContainer');
    if (!grid) return;

    if (state.currentUser && (state.currentUser.role === 'admin' || state.currentUser.role === 'secretary')) {
        if (adminBtnContainer) adminBtnContainer.style.display = 'block';
    } else {
        if (adminBtnContainer) adminBtnContainer.style.display = 'none';
    }

    grid.innerHTML = '';

    if (!state.committee || state.committee.length === 0) {
        grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 30px 15px; background: white; border-radius: 14px; border: 1.5px dashed var(--border-color);">
            <i class="fa-solid fa-users-slash" style="font-size: 32px; color: var(--text-muted); margin-bottom: 8px;"></i>
            <p style="font-size: 13px; font-weight: 600;">পরিচালনা কমিটি ও সমাজ সর্দারদের কোনো তথ্য পাওয়া যায়নি।</p>
            <p style="font-size: 11px; color: #888; margin-top: 4px;">এডমিন প্যানেল থেকে তথ্য সংযোজন করুন।</p>
        </div>`;
        return;
    }

    let list = [...state.committee];
    if (currentCommFilter === 'executive') {
        list = list.filter(m => !m.category || m.category === 'Executive');
    } else if (currentCommFilter === 'sardar') {
        list = list.filter(m => m.category === 'Sardar' || (m.designation && m.designation.includes('সর্দার')));
    }

    if (list.length === 0) {
        grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 25px 15px; background: white; border-radius: 14px; border: 1px dashed var(--border-color);">
            <p style="font-size: 12px;">এই ক্যাটাগরিতে কোনো সদস্য পাওয়া যায়নি।</p>
        </div>`;
        return;
    }

    list.forEach(m => {
        const card = document.createElement('div');
        card.className = 'committee-member-card';
        card.style.cssText = `
            background: #ffffff;
            border: 1px solid var(--border-color);
            border-radius: 16px;
            padding: 14px 10px;
            text-align: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.05);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: space-between;
            position: relative;
            transition: all 0.2s ease;
        `;

        const photoHTML = m.photo 
            ? `<img src="${m.photo}" alt="${m.name}" style="width: 100%; height: 100%; object-fit: cover; border-radius: 50%;">`
            : `<div style="font-size: 32px; color: var(--primary-color);"><i class="fa-solid fa-user-tie"></i></div>`;

        const categoryTag = m.category === 'Sardar' || (m.designation && m.designation.includes('সর্দার'))
            ? '<span style="font-size: 9px; background: #fff8e1; color: #b78103; border: 1px solid #ffe082; padding: 1px 6px; border-radius: 10px; margin-top: 2px; font-weight: 700;">সমাজ সর্দার</span>'
            : '<span style="font-size: 9px; background: #e8f5e9; color: #1b5e20; border: 1px solid #c8e6c9; padding: 1px 6px; border-radius: 10px; margin-top: 2px; font-weight: 700;">পরিচালনা কমিটি</span>';

        card.innerHTML = `
            <div style="width: 72px; height: 72px; border-radius: 50%; background: #ffffff; border: 2.5px solid var(--primary-color); padding: 3px; box-shadow: 0 3px 8px rgba(15,81,50,0.18); margin-bottom: 8px; overflow: hidden; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                ${photoHTML}
            </div>

            <div style="font-size: 13px; font-weight: 800; color: #111111; margin-bottom: 3px; line-height: 1.3;">
                ${m.name}
            </div>

            <div style="font-size: 11px; font-weight: 700; color: var(--primary-color); margin-bottom: 2px;">
                ${m.designation || 'কমিটি সদস্য'}
            </div>

            <div style="margin-bottom: 8px;">
                ${categoryTag}
            </div>

            <div style="font-size: 11px; font-weight: 600; color: #444; margin-bottom: 10px; display: flex; align-items: center; justify-content: center; gap: 4px;">
                <i class="fa-solid fa-phone" style="font-size: 10px; color: var(--secondary-color);"></i>
                <span>${m.phone ? englishToBanglaNum(m.phone) : '—'}</span>
            </div>

            ${m.phone ? `
            <a href="tel:${m.phone}" class="btn" style="width: 100%; height: 32px; font-size: 11px; padding: 0; display: flex; align-items: center; justify-content: center; gap: 6px; border-radius: 8px; background: var(--primary-color); color: white; border: none; font-weight: 700; text-decoration: none; box-shadow: 0 2px 5px rgba(15,81,50,0.2);">
                <i class="fa-solid fa-phone-volume"></i> কল করুন
            </a>` : ''}
        `;

        grid.appendChild(card);
    });
}

// Global slider interval variable
let committeeSliderInterval = null;

// Render Managing Committee Carousel on Dashboard
function renderCommitteeDashboard() {
    const container = document.getElementById('committeeContainer');
    if (!container) return;
    container.innerHTML = '';

    if (!state.committee || state.committee.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--text-muted); width: 100%; padding: 15px; font-size: 12px;">পরিচালনা কমিটির কোনো তথ্য নেই। এডমিন প্যানেল থেকে যোগ করুন।</div>';
        return;
    }

    state.committee.forEach((m, idx) => {
        const item = document.createElement('div');
        item.style.flex = '0 0 135px';
        item.style.background = 'white';
        item.style.border = '1px solid var(--border-color)';
        item.style.borderRadius = '14px';
        item.style.padding = '12px 10px';
        item.style.textAlign = 'center';
        item.style.display = 'flex';
        item.style.flexDirection = 'column';
        item.style.alignItems = 'center';
        item.style.boxShadow = 'var(--shadow-sm)';
        item.style.transition = 'transform 0.4s cubic-bezier(0.25, 0.8, 0.25, 1), border-color 0.4s ease, box-shadow 0.4s ease';
        
        const avatar = m.photo ? `<img src="${m.photo}" style="width: 50px; height: 50px; border-radius: 50%; object-fit: cover; border: 2px solid var(--primary-light); margin-bottom: 6px;">` : `<div style="width: 50px; height: 50px; border-radius: 50%; background: rgba(15, 81, 50, 0.14); color: var(--primary-color); display: flex; align-items: center; justify-content: center; font-size: 20px; border: 2px solid var(--primary-light); margin-bottom: 6px;"><i class="fa-solid fa-user-tie"></i></div>`;

        item.innerHTML = `
            ${avatar}
            <div style="font-size: 11px; font-weight: bold; color: var(--text-main); margin-bottom: 4px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${m.name}">${m.name}</div>
            <div style="font-size: 9px; font-weight: 700; color: #ffffff; background: var(--primary-color); padding: 2px 8px; border-radius: 20px; margin-bottom: 8px; display: inline-block;">${m.designation}</div>
            <a href="tel:${m.phone}" style="width: 26px; height: 26px; border-radius: 50%; background: var(--primary-light); color: var(--primary-color); display: flex; align-items: center; justify-content: center; font-size: 11px; text-decoration: none; transition: transform 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1.0)'" title="কল করুন">
                <i class="fa-solid fa-phone"></i>
            </a>
        `;
        container.appendChild(item);
    });

    let currentIndex = 0;
    
    // Professional center-alignment and styling highlight helper
    const highlightCard = (index) => {
        const cards = container.children;
        if (cards.length === 0 || index >= cards.length) return;
        
        const targetCard = cards[index];
        
        // Reset all cards to normal state
        Array.from(cards).forEach(c => {
            c.style.transform = 'scale(1.0)';
            c.style.borderColor = 'var(--border-color)';
            c.style.boxShadow = 'var(--shadow-sm)';
        });
        
        // Highlight active sliding card
        targetCard.style.transform = 'scale(1.05)';
        targetCard.style.borderColor = 'var(--primary-color)';
        targetCard.style.boxShadow = 'var(--shadow-md)';

        // Math formula for absolute center alignment inside scroll viewport
        const containerCenter = container.clientWidth / 2;
        const cardCenter = targetCard.clientWidth / 2;
        const scrollPosition = targetCard.offsetLeft - container.offsetLeft - containerCenter + cardCenter;
        
        container.scrollTo({
            left: scrollPosition,
            behavior: 'smooth'
        });
    };

    // Auto sliding interval setup
    if (committeeSliderInterval) clearInterval(committeeSliderInterval);
    
    const slideDelay = 3500; // 3.5 seconds

    // Initial highlight delay to allow DOM render calculations
    setTimeout(() => {
        highlightCard(0);
    }, 200);

    committeeSliderInterval = setInterval(() => {
        const cards = container.children;
        if (cards.length <= 1) return;

        currentIndex++;
        if (currentIndex >= cards.length) {
            currentIndex = 0; // Loop back from end to start (শেষ থেকে শুরুতে)
        }

        highlightCard(currentIndex);
    }, slideDelay);
}

// Handle Waiver Form Submission (President Only)
function handleWaiverSubmit(e) {
    e.preventDefault();
    if (state.currentUser.role !== 'president') return;
    
    const memberId = document.getElementById('wpMemberId').value;
    const waiverAmount = parseFloat(document.getElementById('wpAmount').value);
    const reason = document.getElementById('wpReason').value.trim();
    const date = new Date().toISOString().split('T')[0];
    
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;
    
    if (isNaN(waiverAmount) || waiverAmount <= 0) {
        alert("সদস্যের চাঁদা মওকুফের সঠিক পরিমাণ দিন!");
        return;
    }
    
    let remainingWaiver = waiverAmount;
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonthLimit = now.getMonth() + 1;
    
    const joinParts = (member.join_date || '2025-01-01').split('-');
    const joinYear = parseInt(joinParts[0]) || 2025;
    const joinMonth = parseInt(joinParts[1]) || 1;
    
    // First apply waiver against any positive opening_arrears (previous due)
    const positiveOpening = parseFloat(member.opening_arrears || 0);
    if (positiveOpening > 0 && remainingWaiver > 0) {
        const waiveOpening = Math.min(remainingWaiver, positiveOpening);
        member.opening_arrears = parseFloat((positiveOpening - waiveOpening).toFixed(2));
        remainingWaiver = parseFloat((remainingWaiver - waiveOpening).toFixed(2));
    }

    // Allocate remaining waiver amount as subscription fee reductions chronologically
    for (let year = joinYear; year <= currentYear && remainingWaiver > 0; year++) {
        const startM = year === joinYear ? joinMonth : 1;
        const endM = year === currentYear ? currentMonthLimit : 12;
        
        for (let m = startM; m <= endM && remainingWaiver > 0; m++) {
            let sub = state.subscriptions.find(s => s.member_id === memberId && s.year === year && s.month === m);
            if (!sub) {
                sub = {
                    id: `sub-${memberId}-${year}-${m}`,
                    member_id: memberId,
                    year: year,
                    month: m,
                    amount_paid: 0,
                    due_amount: member.monthly_fee,
                    status: 'Unpaid',
                    last_payment_date: ''
                };
                state.subscriptions.push(sub);
            }
            
            const currentDue = member.monthly_fee - parseFloat(sub.amount_paid);
            if (currentDue > 0) {
                const waiveForThisMonth = Math.min(remainingWaiver, currentDue);
                
                sub.amount_paid = parseFloat(sub.amount_paid) + waiveForThisMonth;
                sub.due_amount = member.monthly_fee - sub.amount_paid;
                sub.status = sub.due_amount <= 0 ? 'Paid' : 'Partial';
                sub.last_payment_date = date;
                sub.receipt_no = 'মওকুফ'; // Tagged as waived
                
                remainingWaiver -= waiveForThisMonth;
            }
        }
    }
    
    // If there is excess waiver, add as advance balance
    if (remainingWaiver > 0) {
        member.advance_balance = parseFloat(member.advance_balance || 0) + remainingWaiver;
        processAdvanceDeductions();
    }
    
    saveState();
    closeModal('member-details-modal');
    refreshAppUI();
    
    alert(`৳ ${englishToBanglaNum(waiverAmount.toString())} চাঁদা মওকুফ সফলভাবে সম্পন্ন হয়েছে। মওকুফের কারণ: ${reason}`);
}

// Cleanup soft-deleted members after 60 days
function cleanupPermanentlyDeletedMembers() {
    const now = new Date();
    const limitMs = 60 * 24 * 60 * 60 * 1000; // 60 days
    let stateChanged = false;

    if (!state.members) return;

    state.members = state.members.filter(member => {
        if (member.status === 'Deleted' && member.deleted_at) {
            const deletedDate = new Date(member.deleted_at);
            const diffMs = now - deletedDate;
            if (diffMs > limitMs) {
                // Permanently remove subscriptions
                state.subscriptions = state.subscriptions.filter(s => s.member_id !== member.id);
                stateChanged = true;
                return false;
            }
        }
        return true;
    });

    if (stateChanged) {
        saveState();
    }
}

// Toggle Member Suspension (General Secretary or Admin Only)
function toggleMemberSuspension(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    const role = state.currentUser.role;
    if (role !== 'secretary' && role !== 'admin') {
        alert("শুধুমাত্র সাধারণ সম্পাদক এবং এডমিন সদস্যপদ স্থগিত করতে পারবেন!");
        return;
    }

    if (member.status === 'Suspended') {
        member.status = 'Active';
        alert(`সদস্য ${member.name}-এর সদস্যপদ সফলভাবে সক্রিয় করা হয়েছে।`);
    } else {
        member.status = 'Suspended';
        alert(`সদস্য ${member.name}-এর সদস্যপদ সাময়িকভাবে স্থগিত করা হয়েছে।`);
    }

    saveState();
    closeModal('member-details-modal');
    refreshAppUI();
}

// Request Member Deletion (Non-Admin roles request deletion)
function requestMemberDeletion(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    if (member.delete_requested) {
        alert("এই সদস্যকে ডিলিট করার আবেদন অলরেডি পেন্ডিং রয়েছে!");
        return;
    }

    member.delete_requested = true;
    saveState();
    closeModal('member-details-modal');
    refreshAppUI();
    
    alert(`সদস্য ${member.name}-কে ডিলিট করার আবেদন এডমিন প্যানেলে পাঠানো হয়েছে। এডমিন অনুমোদন করলে এটি রিসাইকেল বিনে চলে যাবে।`);
}

// Approve Member Deletion (Admin Only - Soft Delete for 60 Days)
function approveDeletionRequest(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    if (state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন ডিলিট আবেদন অনুমোদন করতে পারবেন!");
        return;
    }

    member.status = 'Deleted';
    member.delete_requested = false;
    member.deleted_at = new Date().toISOString(); // Soft delete timestamp
    
    saveState();
    closeModal('member-details-modal');
    refreshAppUI();
    
    alert(`সদস্য ${member.name}-এর ডিলিট আবেদন অনুমোদিত হয়েছে। সদস্যপদ বাতিল করে ৬০ দিনের জন্য রিসাইকেল বিনে পাঠানো হয়েছে।`);
}

// Reject Member Deletion Request (Admin Only)
function rejectDeletionRequest(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    if (state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন ডিলিট আবেদন বাতিল করতে পারবেন!");
        return;
    }

    member.delete_requested = false;
    saveState();
    closeModal('member-details-modal');
    refreshAppUI();
    
    alert(`সদস্য ${member.name}-এর ডিলিট আবেদন বাতিল করা হয়েছে।`);
}

// Render Global DB Recycle Bin (30-day snapshots)
function renderGlobalRecycleBin() {
    const container = document.getElementById('globalRecycleBinList');
    if (!container) return;
    container.innerHTML = '';

    if (!state.global_recycle_bin || state.global_recycle_bin.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 15px; font-size: 12px;">কোনো মুছে ফেলা ডাটাবেস নেই।</div>';
        return;
    }

    const now = new Date();

    // Sort descending by deletedAt (with safe fallback for legacy deleted_at)
    const getSnapTs = (s) => (s && (s.deletedAt || s.deleted_at)) || new Date().toISOString();
    const sortedBin = [...state.global_recycle_bin].filter(Boolean).sort((a, b) => new Date(getSnapTs(b)) - new Date(getSnapTs(a)));

    sortedBin.forEach((snapshot, sortedIndex) => {
        // Find original index
        const originalIndex = state.global_recycle_bin.indexOf(snapshot);
        const snapTs = getSnapTs(snapshot);
        const deletedDate = new Date(snapTs);
        const diffMs = now - deletedDate;
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const remainingDays = Math.max(0, 30 - diffDays);

        const card = document.createElement('div');
        card.style.display = 'flex';
        card.style.justifyContent = 'space-between';
        card.style.alignItems = 'center';
        card.style.padding = '10px';
        card.style.border = '1px solid #ffeeba';
        card.style.borderRadius = '8px';
        card.style.background = '#fff8e5';
        card.style.fontSize = '12px';

        const datePart = String(snapTs).includes('T') ? String(snapTs).split('T')[0] : String(snapTs).substring(0, 10);
        const txLabelHtml = snapshot.type === 'TRANSACTION' && snapshot.label
            ? `<div style="font-size: 10.5px; color: #b71c1c; font-weight: 600; margin-top: 2px;">মুছে ফেলা লেনদেন: ${snapshot.label}</div>`
            : '';
        card.innerHTML = `
            <div>
                <strong>${formatDate(datePart)}</strong> - ${deletedDate.toLocaleTimeString('bn-BD')}
                ${txLabelHtml}
                <div style="font-size: 10px; color: #856404; margin-top: 2px;">
                    <i class="fa-solid fa-clock"></i> আর ${englishToBanglaNum(remainingDays.toString())} দিন পর মুছে যাবে
                </div>
                <div style="font-size: 10px; color: #333; margin-top: 2px;">
                    সদস্য: ${englishToBanglaNum(snapshot.members?.length.toString() || '0')}, লেনদেন: ${englishToBanglaNum(snapshot.transactions?.length.toString() || '0')}
                </div>
            </div>
            <button class="btn btn-primary" style="height: 28px; padding: 0 10px; font-size: 11px;" onclick="restoreGlobalRecycleBin(${originalIndex})">
                <i class="fa-solid fa-rotate-left"></i> রিস্টোর
            </button>
        `;
        container.appendChild(card);
    });
}

// Restore entire database from global recycle bin snapshot
window.restoreGlobalRecycleBin = function(index) {
    if (confirm("আপনি কি নিশ্চিতভাবে এই ডাটাবেসটি রিস্টোর করতে চান? আপনার বর্তমান ডাটাবেসটির একটি ব্যাকআপ রিসাইকেল বিনে যুক্ত থাকবে।")) {
        const snapshot = state.global_recycle_bin[index];
        if (!snapshot) return;

        // Take safety snapshot of current state before restoring
        backupToRecycleBin();

        // Restore active arrays
        state.members = JSON.parse(JSON.stringify(snapshot.members || []));
        state.transactions = JSON.parse(JSON.stringify(snapshot.transactions || []));
        state.subscriptions = JSON.parse(JSON.stringify(snapshot.subscriptions || []));
        if (snapshot.committee) {
            state.committee = JSON.parse(JSON.stringify(snapshot.committee));
        }

        saveState({ allowDeletion: true });
        refreshAppUI();
        if (typeof renderGlobalRecycleBin === 'function') renderGlobalRecycleBin();
        alert("সফলভাবে ডাটাবেসটি রিস্টোর করা হয়েছে!");
    }
};

// Render Soft-deleted members in Admin settings panel
function renderRecycleBin() {
    const container = document.getElementById('recycleBinList');
    if (!container) return;
    container.innerHTML = '';

    const deletedMembers = state.members.filter(m => m.status === 'Deleted');

    if (deletedMembers.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 15px; font-size: 12px;">রিসাইকেল বিন ফাঁকা রয়েছে।</div>';
        return;
    }

    const now = new Date();

    deletedMembers.forEach(m => {
        const deletedDate = new Date(m.deleted_at);
        const diffMs = now - deletedDate;
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const remainingDays = Math.max(0, 60 - diffDays);

        const card = document.createElement('div');
        card.style.display = 'flex';
        card.style.justifyContent = 'space-between';
        card.style.alignItems = 'center';
        card.style.padding = '10px';
        card.style.border = '1px solid #f5c6cb';
        card.style.borderRadius = '8px';
        card.style.background = '#fff3f3';
        card.style.fontSize = '12px';

        card.innerHTML = `
            <div>
                <strong>${m.name}</strong>
                <div style="font-size: 10px; color: #721c24; margin-top: 2px;">
                    <i class="fa-solid fa-clock"></i> ${englishToBanglaNum(remainingDays.toString())} দিন পর স্থায়ীভাবে ডিলিট হবে
                </div>
            </div>
            <button onclick="restoreDeletedMember('${m.id}')" class="btn btn-primary btn-small" style="background-color: #28a745; border-color: #28a745; padding: 4px 10px; font-size: 10px; height: auto;">
                <i class="fa-solid fa-trash-arrow-up"></i> পুনরুদ্ধার
            </button>
        `;
        container.appendChild(card);
    });
}

// Restore Soft-Deleted Member (Admin Only)
function restoreDeletedMember(memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    if (state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন সদস্য পুনরুদ্ধার করতে পারবেন!");
        return;
    }

    member.status = 'Active';
    delete member.deleted_at;
    
    saveState();
    renderRecycleBin();
    refreshAppUI();
    
    alert(`সদস্য ${member.name}-কে রিসাইকেল বিন থেকে সফলভাবে পুনরুদ্ধার করা হয়েছে।`);
}

// Bulk Import Members from Excel / CSV (SheetJS)
function handleBulkImport(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const data = new Uint8Array(evt.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            
            // Read first worksheet
            const sheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[sheetName];
            
            // Convert to JSON array of arrays
            const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
            if (rows.length <= 1) {
                alert("এক্সেল ফাইলে কোনো ডাটা পাওয়া যায়নি!");
                return;
            }

            // Find header indexes case-insensitively
            const headerRow = rows[0].map(h => (h ? h.toString().trim().toLowerCase() : ''));
            const nameIdx = headerRow.findIndex(h => h === 'name' || h === 'নাম');
            const mobileIdx = headerRow.findIndex(h => h === 'mobile' || h === 'মোবাইল' || h === 'ফোন' || h === 'phone');
            const arrearsIdx = headerRow.findIndex(h => h === 'arrears' || h === 'বকেয়া' || h === 'বকেয়া টাকা');

            if (nameIdx === -1 || mobileIdx === -1 || arrearsIdx === -1) {
                alert("এক্সেল ফাইলের হেডার সারিতে অবশ্যই 'Name', 'Mobile', এবং 'Arrears' কলামগুলো থাকতে হবে!");
                return;
            }

            let importCount = 0;
            let skipCount = 0;
            const currentYear = new Date().getFullYear();
            const defaultMonthlyFee = 150; // Standard general member monthly fee

            for (let i = 1; i < rows.length; i++) {
                const row = rows[i];
                if (!row || row.length === 0) continue;

                const rawName = row[nameIdx];
                const rawMobile = row[mobileIdx];
                const rawArrears = row[arrearsIdx];

                if (!rawName) {
                    skipCount++;
                    continue;
                }

                const name = rawName.toString().trim();
                let mobile = '';
                
                if (rawMobile) {
                    const cleanMobile = rawMobile.toString().replace(/[^0-9]/g, '').trim();
                    if (cleanMobile.length > 0) {
                        mobile = cleanMobile;
                        if (mobile.length < 11) {
                            skipCount++;
                            continue;
                        }
                        if (mobile.length > 11) {
                            mobile = mobile.substr(mobile.length - 11);
                        }

                        // Check for duplicate mobile only if mobile is provided
                        const exists = state.members.some(m => m.phone === mobile);
                        if (exists) {
                            skipCount++;
                            continue;
                        }
                    }
                }

                const arrears = parseFloat(rawArrears) || 0;
                const memberId = 'member-bulk-' + Date.now() + '-' + Math.floor(Math.random() * 10000);

                const now = new Date();
                let currentMonth = now.getMonth() + 1;
                let currentYear = now.getFullYear();

                let remainingArrears = arrears;
                let joinYear = currentYear;
                let joinMonth = currentMonth;

                // Collect subscriptions backward to match the exact arrears
                const subsToPush = [];
                let tempYear = currentYear;
                let tempMonth = currentMonth;
                let firstLoop = true;

                while (remainingArrears > 0 || firstLoop) {
                    firstLoop = false;
                    
                    const thisMonthDue = Math.min(remainingArrears, defaultMonthlyFee);
                    const amountPaid = defaultMonthlyFee - thisMonthDue;
                    
                    subsToPush.push({
                        id: `sub-${memberId}-${tempYear}-${tempMonth}`,
                        member_id: memberId,
                        year: tempYear,
                        month: tempMonth,
                        amount_paid: amountPaid,
                        due_amount: thisMonthDue,
                        status: amountPaid <= 0 ? 'Unpaid' : (thisMonthDue <= 0 ? 'Paid' : 'Partial'),
                        last_payment_date: ''
                    });
                    
                    joinYear = tempYear;
                    joinMonth = tempMonth;
                    
                    remainingArrears -= thisMonthDue;
                    
                    // Move backward one month
                    tempMonth--;
                    if (tempMonth < 1) {
                        tempMonth = 12;
                        tempYear--;
                    }
                }

                // Format join date as YYYY-MM-DD
                const joinMonthStr = joinMonth < 10 ? '0' + joinMonth : joinMonth.toString();
                const joinDate = `${joinYear}-${joinMonthStr}-01`;

                const newMember = {
                    id: memberId,
                    name: name,
                    phone: mobile,
                    address: 'বাল্ক আপলোড',
                    member_type: 'General',
                    monthly_fee: defaultMonthlyFee,
                    join_date: joinDate,
                    status: 'Active',
                    delete_requested: false
                };

                state.members.push(newMember);

                // Add the generated subscriptions
                subsToPush.forEach(sub => {
                    state.subscriptions.push(sub);
                });

                importCount++;
            }

            saveState();
            refreshAppUI();
            
            // Reset file input
            document.getElementById('bulkMemberFileInput').value = '';

            let resultMsg = `${englishToBanglaNum(importCount.toString())} জন সদস্য সফলভাবে এক্সেল থেকে ইম্পোর্ট করা হয়েছে।`;
            if (skipCount > 0) {
                resultMsg += ` (মোবাইল নম্বর ডুপ্লিকেট বা ডাটা অসম্পূর্ণ থাকায় ${englishToBanglaNum(skipCount.toString())} টি এন্ট্রি বাদ দেওয়া হয়েছে)`;
            }
            alert(resultMsg);

        } catch (err) {
            console.error(err);
            alert("এক্সেল ফাইল রিড করার সময় সমস্যা হয়েছে! দয়া করে সঠিক ফাইল নির্বাচন করুন।");
        }
    };
    reader.readAsArrayBuffer(file);
}

// ================== FORGOT PASSWORD PASSWORD RECOVERY LOGIC ==================

// Forgot Password recovery session state
let fpSession = {
    role: '',
    phone: '',
    otp: '',
    attempts: 0
};

// Open Forgot Password Modal
function openForgotPasswordModal(e) {
    if (e) e.preventDefault();
    
    // Reset session
    fpSession = {
        role: '',
        phone: '',
        otp: '',
        attempts: 0
    };
    
    // Reset forms
    document.getElementById('fpVerifyForm').reset();
    document.getElementById('fpOtpForm').reset();
    document.getElementById('fpResetForm').reset();
    
    // Show step 1, hide steps 2 and 3
    document.getElementById('fpVerifyForm').style.display = 'block';
    document.getElementById('fpOtpForm').style.display = 'none';
    document.getElementById('fpResetForm').style.display = 'none';
    
    openModal('forgot-password-modal');
}

// Step 1: Submit verification role + phone
function handleFPVerifySubmit(e) {
    e.preventDefault();
    
    const role = document.getElementById('fpRole').value;
    const phone = document.getElementById('fpPhone').value.trim();
    
    const user = state.users[role];
    if (!user || !user.phone || user.phone !== phone) {
        alert("এই পদবীর জন্য প্রদানকৃত মোবাইল নম্বরটি সঠিক নয়!");
        return;
    }
    
    // Generate a random 4-digit OTP
    const otp = Math.floor(1000 + Math.random() * 9000).toString();
    fpSession.role = role;
    fpSession.phone = phone;
    fpSession.otp = otp;
    fpSession.attempts = 3;
    
    // Transition to step 2 (OTP Entry)
    document.getElementById('fpVerifyForm').style.display = 'none';
    document.getElementById('fpOtpForm').style.display = 'block';
    
    // Show the simulated SMS notification on screen
    const rawMsg = `বাইতুল মামুর জামে মসজিদ: আপনার পাসওয়ার্ড পুনরুদ্ধারের ওটিপি কোডটি হলো: ${otp}। এটি গোপন রাখুন।`;
    showSimulatedSMSToast(rawMsg);
}

// Step 2: Submit OTP validation
function handleFPOtpSubmit(e) {
    e.preventDefault();
    
    const code = document.getElementById('fpOtpCode').value.trim();
    if (code === fpSession.otp) {
        // Transition to step 3 (Reset password)
        document.getElementById('fpOtpForm').style.display = 'none';
        document.getElementById('fpResetForm').style.display = 'block';
    } else {
        fpSession.attempts--;
        if (fpSession.attempts <= 0) {
            alert("অতিরিক্ত ভুল ওটিপি প্রদানের কারণে পাসওয়ার্ড পুনরুদ্ধার প্রক্রিয়াটি বাতিল করা হলো।");
            closeModal('forgot-password-modal');
        } else {
            alert(`ভুল ওটিপি কোড! অনুগ্রহ করে পুনরায় চেষ্টা করুন। (অবশিষ্ট সুযোগ: ${englishToBanglaNum(fpSession.attempts.toString())} বার)`);
        }
    }
}

// Step 3: Submit Reset Password
function handleFPResetSubmit(e) {
    e.preventDefault();
    
    const newPass = document.getElementById('fpNewPassword').value.trim();
    const confirmPass = document.getElementById('fpConfirmPassword').value.trim();
    
    if (newPass.length < 4) {
        alert("পাসওয়ার্ড ন্যূনতম ৪ ডিজিটের হতে হবে!");
        return;
    }
    
    if (newPass !== confirmPass) {
        alert("উভয় পাসওয়ার্ড হুবহু একই হতে হবে!");
        return;
    }
    
    // Save new password
    if (state.users[fpSession.role]) {
        state.users[fpSession.role].password = newPass;
        saveState();
        alert(`${state.users[fpSession.role].name}-এর পাসওয়ার্ড সফলভাবে রিসেট করা হয়েছে। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।`);
        closeModal('forgot-password-modal');
    } else {
        alert("পাসওয়ার্ড রিসেট করতে সমস্যা হয়েছে!");
        closeModal('forgot-password-modal');
    }
}

// Show a beautiful premium top SMS Toast Alert on Screen
function showSimulatedSMSToast(msg) {
    const existing = document.getElementById('sms-toast-notification');
    if (existing) existing.remove();
    
    const toast = document.createElement('div');
    toast.id = 'sms-toast-notification';
    toast.style.cssText = `
        position: fixed;
        top: 20px;
        left: 50%;
        transform: translateX(-50%);
        background: #1e293b;
        color: #f8fafc;
        border-left: 5px solid #22c55e;
        padding: 15px 20px;
        border-radius: 12px;
        box-shadow: 0 10px 25px rgba(0,0,0,0.3);
        z-index: 999999;
        font-family: 'Hind Siliguri', sans-serif;
        font-size: 13px;
        max-width: 90%;
        width: 380px;
        display: flex;
        align-items: center;
        gap: 12px;
        animation: slideDown 0.3s ease;
    `;
    toast.innerHTML = `
        <div style="font-size: 24px;">✉️</div>
        <div>
            <div style="font-weight: bold; color: #22c55e; margin-bottom: 2px;">মোবাইল মেসেজ (SMS)</div>
            <div>${msg}</div>
        </div>
    `;
    document.body.appendChild(toast);
    
    const style = document.createElement('style');
    style.innerHTML = `
        @keyframes slideDown {
            from { top: -80px; opacity: 0; }
            to { top: 20px; opacity: 1; }
        }
    `;
    document.head.appendChild(style);
    
    // Auto-remove toast after 12 seconds
    setTimeout(() => {
        if (toast) toast.remove();
    }, 12000);
}

// Handle Arrears Adjustment Submission (Secretary and Admin Only)
function handleArrearsAdjustmentSubmit(e) {
    try {
        e.preventDefault();
        
        if (!state.currentUser || (state.currentUser.role !== 'admin' && state.currentUser.role !== 'secretary')) {
            alert("শুধুমাত্র সাধারণ সম্পাদক ও এডমিন বকেয়া টাকা সমন্বয় করতে পারবেন!");
            return;
        }

        if (!Array.isArray(state.members)) state.members = [];

        const memberId = document.getElementById('adjMemberId').value;
        const type = document.getElementById('adjType').value;
        const amount = parseFloat(document.getElementById('adjAmount').value);
        const reason = document.getElementById('adjReason').value.trim();

        if (isNaN(amount) || (type === 'advance_set' ? amount < 0 : amount <= 0)) {
            alert(type === 'advance_set' ? "টাকার পরিমাণ ০ বা তার বেশি হতে হবে!" : "টাকার পরিমাণ অবশ্যই ০-এর চেয়ে বেশি হতে হবে!");
            return;
        }

        // Fix integer vs string silent bug by converting both to string
        const member = state.members.find(m => m && m.id && m.id.toString() === memberId.toString());
        if (!member) {
            alert("সদস্য খুঁজে পাওয়া যায়নি!");
            return;
        }

        // Convert existing opening arrears to float to prevent string concatenation
        let currentOpening = parseFloat(member.opening_arrears || 0);
        let typeStr = "";

        if (type === 'decrease') {
            member.opening_arrears = currentOpening - amount;
            typeStr = 'বকেয়া হ্রাস';
        } else if (type === 'increase') {
            member.opening_arrears = currentOpening + amount;
            typeStr = 'বকেয়া বৃদ্ধি';
        } else if (type === 'advance_increase') {
            let currentTotalAdv = getMemberAdvanceBalance(member.id);
            setMemberTotalAdvance(member, currentTotalAdv + amount);
            typeStr = 'অগ্রিম জমা বৃদ্ধি';
        } else if (type === 'advance_decrease') {
            let currentTotalAdv = getMemberAdvanceBalance(member.id);
            if (amount > currentTotalAdv) {
                alert(`অগ্রিম জমার চেয়ে কমানোর পরিমাণ বেশি হতে পারে না! (বর্তমান মোট অগ্রিম জমা: ৳ ${englishToBanglaNum(currentTotalAdv.toFixed(0))})`);
                return;
            }
            setMemberTotalAdvance(member, currentTotalAdv - amount);
            typeStr = 'অগ্রিম জমা হ্রাস';
        } else if (type === 'advance_set') {
            setMemberTotalAdvance(member, amount);
            typeStr = `অগ্রিম জমা নির্ধারণ (৳ ${englishToBanglaNum(amount.toFixed(0))})`;
        }

        saveState();
        closeModal('member-details-modal');
        refreshAppUI();

        alert(`${member.name}-এর ${typeStr} সফলভাবে সম্পন্ন হয়েছে। (কারণ: ${reason})`);
    } catch (err) {
        console.error("Error adjusting arrears: ", err);
        alert("বকেয়া সমন্বয় করার সময় একটি ত্রুটি হয়েছে।\nError Details: " + err.message);
    }
}

// ==========================================
// Khata Make (Ledger Printing) Functions
// ==========================================
function numberToBanglaWords(amount) {
    amount = Math.floor(parseFloat(amount) || 0);
    if (amount <= 0) return 'শূন্য টাকা মাত্র';

    const banglaNums = {
        0: '', 1: 'এক', 2: 'দুই', 3: 'তিন', 4: 'চার', 5: 'পাঁচ', 6: 'ছয়', 7: 'সাত', 8: 'আট', 9: 'নয়', 10: 'দশ',
        11: 'এগারো', 12: 'বারো', 13: 'তেরো', 14: 'চৌদ্দ', 15: 'পনেরো', 16: 'ষোলো', 17: 'সতেরো', 18: 'আঠারো', 19: 'উনিশ', 20: 'বিশ',
        21: 'একুশ', 22: 'বাইশ', 23: 'তেইশ', 24: 'চব্বিশ', 25: 'পঁচিশ', 26: 'ছাব্বিশ', 27: 'সাতাশ', 28: 'আটাশ', 29: '২৯',
        30: 'ত্রিশ', 31: 'একত্রিশ', 32: 'বত্রিশ', 33: 'তেত্রিশ', 34: 'চৌত্রিশ', 35: 'পঁয়ত্রিশ', 36: 'ছত্রিশ', 37: 'সাইত্রিশ', 38: 'আটত্রিশ', 39: '৩৯',
        40: 'চল্লিশ', 41: 'একচল্লিশ', 42: 'বিয়াল্লিশ', 43: 'তেতাল্লিশ', 44: 'চৌয়াল্লিশ', 45: 'পয়তাল্লিশ', 46: 'ছেচল্লিশ', 47: 'সাতচল্লিশ', 48: 'আটচল্লিশ', 49: '৪৯',
        50: 'পঞ্চাশ', 51: 'একান্ন', 52: 'বায়ান্ন', 53: 'তিপ্পান্ন', 54: 'চৌয়ান্ন', 55: 'পঞ্চান্ন', 56: 'ছাপ্পান্ন', 57: 'সাতান্ন', 58: 'আটান্ন', 59: '৫৯',
        60: 'ষাট', 61: 'একষট্টি', 62: 'বাষট্টি', 63: 'তেষট্টি', 64: 'চৌষট্টি', 65: 'পঁয়ষট্টি', 66: 'ছেষট্টি', 67: 'সাতষট্টি', 68: 'আটষট্টি', 69: '৬৯',
        70: 'সত্তর', 71: 'একাত্তর', 72: 'বাহাত্তর', 73: 'তিয়াত্তর', 74: 'চৌহাত্তর', 75: 'পঁচাত্তর', 76: 'ছিয়াত্তর', 77: 'সাতাত্তর', 78: 'আটাত্তর', 79: '৭৯',
        80: 'আশি', 81: 'একাশি', 82: 'বিরাশি', 83: 'তিরাশি', 84: 'চৌরাশি', 85: 'পঁচাশি', 86: 'ছিয়াশি', 87: 'সাতাশি', 88: 'আটাশি', 89: '৮৯',
        90: 'নব্বই', 91: 'একানব্বই', 92: 'বিয়ানব্বই', 93: 'তিরানব্বই', 94: 'চৌরানব্বই', 95: 'পঁচানব্বই', 96: 'ছিয়ানব্বই', 97: 'সাতানব্বই', 98: 'আটানব্বই', 99: 'নিরানব্বই'
    };

    function convertGroup(n) {
        if (n <= 0) return '';
        return banglaNums[n] || n.toString();
    }

    let words = '';
    let crore = Math.floor(amount / 10000000);
    amount %= 10000000;
    let lakh = Math.floor(amount / 100000);
    amount %= 100000;
    let thousand = Math.floor(amount / 1000);
    amount %= 1000;
    let hundred = Math.floor(amount / 100);
    amount %= 100;

    if (crore > 0) words += convertGroup(crore) + ' কোটি ';
    if (lakh > 0) words += convertGroup(lakh) + ' লাখ ';
    if (thousand > 0) words += convertGroup(thousand) + ' হাজার ';
    if (hundred > 0) words += convertGroup(hundred) + ' শত ';
    if (amount > 0) words += convertGroup(amount) + ' ';

    return words.trim() + ' টাকা মাত্র';
}

// Generate A4 Khata (All Members Monthly Collection Ledger Book)
// ================== ADMIN INDIVIDUAL MEMBER REPORT ==================

function filterAdminMemberDropdown() {
    var searchVal = (document.getElementById('adminMemberSearchInput').value || '').toLowerCase();
    var dropdown = document.getElementById('adminMemberDropdownList');
    dropdown.style.display = 'block';
    dropdown.innerHTML = '';

    var approvedActiveMembers = state.members.filter(function(m) {
        if (!m) return false;
        var st = (m.status || '').toLowerCase();
        return (st === 'active' || st === 'suspended' || st === '') && !m.delete_requested && !m.is_deleted;
    });

    var filtered = approvedActiveMembers.filter(function(m) {
        var realIndex = state.members.findIndex(function(mem) { return mem.id === m.id; }) + 1;
        var displayNum = String(realIndex).padStart(2, '0');
        var displayNumBN = englishToBanglaNum(displayNum);
        return m.name.toLowerCase().includes(searchVal) ||
               (m.phone && m.phone.includes(searchVal)) ||
               displayNum.includes(searchVal) ||
               displayNumBN.includes(searchVal);
    });

    if (filtered.length === 0) {
        dropdown.innerHTML = '<div style="padding: 12px; text-align: center; color: var(--text-muted); font-size: 12px;">কোনো সদস্য পাওয়া যায়নি</div>';
        return;
    }

    filtered.forEach(function(m) {
        var realIndex = state.members.findIndex(function(mem) { return mem.id === m.id; }) + 1;
        var displayNum = String(realIndex).padStart(2, '0');
        var due = calculateMemberTotalDue(m.id);
        var advance = getMemberAdvanceBalance(m.id);

        var item = document.createElement('div');
        item.style.cssText = 'padding: 10px 14px; cursor: pointer; border-bottom: 1px solid #f0f0f0; display: flex; justify-content: space-between; align-items: center; transition: background 0.15s;';
        item.onmouseenter = function() { this.style.backgroundColor = '#f0f7ff'; };
        item.onmouseleave = function() { this.style.backgroundColor = 'white'; };
        
        var statusHtml = '';
        if (advance > 0) {
            statusHtml = '<span style="color: #1b5e20; font-size: 11px; font-weight: 600;">অগ্রিম: ৳ ' + englishToBanglaNum(advance.toFixed(0)) + '</span>';
        } else if (due > 0) {
            statusHtml = '<span style="color: #b71c1c; font-size: 11px; font-weight: 600;">বকেয়া: ৳ ' + englishToBanglaNum(due.toFixed(0)) + '</span>';
        } else {
            statusHtml = '<span style="color: #1b5e20; font-size: 11px;">পরিশোধিত</span>';
        }

        item.innerHTML = '<div><strong style="font-size: 13px;">' + englishToBanglaNum(displayNum) + '. ' + m.name + '</strong><div style="font-size: 11px; color: var(--text-muted);">' + (m.phone ? englishToBanglaNum(m.phone) : '') + '</div></div><div>' + statusHtml + '</div>';

        item.onclick = function() {
            selectAdminMember(m.id);
        };
        dropdown.appendChild(item);
    });
}

function selectAdminMember(memberId) {
    var member = state.members.find(function(m) { return m.id === memberId; });
    if (!member) return;

    document.getElementById('adminSelectedMemberId').value = memberId;
    document.getElementById('adminMemberDropdownList').style.display = 'none';
    document.getElementById('adminMemberSearchInput').value = '';

    var realIndex = state.members.findIndex(function(m) { return m.id === member.id; }) + 1;
    var memberNum = englishToBanglaNum(String(realIndex).padStart(2, '0'));
    var due = calculateMemberTotalDue(memberId);
    var advance = getMemberAdvanceBalance(memberId);

    document.getElementById('adminSelectedMemberName').innerHTML = memberNum + '. ' + member.name;
    
    var metaText = (member.phone ? englishToBanglaNum(member.phone) : '—');
    if (advance > 0) {
        metaText += ' | অগ্রিম: ৳ ' + englishToBanglaNum(advance.toFixed(0));
    } else if (due > 0) {
        metaText += ' | বকেয়া: ৳ ' + englishToBanglaNum(due.toFixed(0));
    } else {
        metaText += ' | পরিশোধিত ✓';
    }
    document.getElementById('adminSelectedMemberMeta').innerHTML = metaText;
    document.getElementById('adminSelectedMemberInfo').style.display = 'block';
}

function clearAdminMemberSelection() {
    document.getElementById('adminSelectedMemberId').value = '';
    document.getElementById('adminSelectedMemberInfo').style.display = 'none';
    document.getElementById('adminMemberSearchInput').value = '';
}

function generateSingleMemberKhata() {
    var memberId = document.getElementById('adminSelectedMemberId').value;
    if (!memberId) {
        alert('অনুগ্রহ করে প্রথমে একজন সদস্য নির্বাচন করুন!');
        return;
    }

    var member = state.members.find(function(m) { return m.id === memberId; });
    if (!member) {
        alert('সদস্য খুঁজে পাওয়া যায়নি!');
        return;
    }

    var yearSelect = document.getElementById('adminIndividualYearSelect');
    var selectedYear = parseInt(yearSelect.value) || new Date().getFullYear();

    // Use generateAllMembersKhata logic but for a single member
    var months = ['জানুয়ারি', 'ফেব্রুয়ারী', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
    var now = new Date();
    var currentYear = now.getFullYear();
    var currentMonth = now.getMonth() + 1;

    var realIndex = state.members.findIndex(function(m) { return m.id === member.id; }) + 1;
    var memberNum = englishToBanglaNum(String(realIndex).padStart(2, '0'));

    var tableRows = '';
    var totalMonthlyFeeSum = 0;
    var totalClaimSum = 0;
    var totalPaidSum = 0;
    var totalRemainingDueSum = 0;

    // Opening arrears computation prior to selectedYear
    var runningArrear = parseFloat(member.opening_arrears || 0);
    var joinParts = (member.join_date || '2025-01-01').split('-');
    var joinYear = parseInt(joinParts[0]) || 2025;
    var joinMonth = parseInt(joinParts[1]) || 1;

    if (joinYear < selectedYear) {
        for (var y = joinYear; y < selectedYear; y++) {
            var sM = y === joinYear ? joinMonth : 1;
            for (var m = sM; m <= 12; m++) {
                var sub = state.subscriptions.find(function(s) { return s.member_id === member.id && s.year === y && s.month === m; });
                var fee = member.member_type === 'Free' ? 0 : (parseFloat(member.monthly_fee) || 0);
                var paid = sub ? parseFloat(sub.amount_paid || 0) : 0;
                runningArrear = (runningArrear + fee) - paid;
            }
        }
    }

    var isFutureYear = selectedYear > currentYear;
    var isPastYear = selectedYear < currentYear;
    var initialBokiaForYear = member.member_type === 'Free' ? 0 : Math.max(0, runningArrear);
    var futureAdvancePaidSum = 0;

    months.forEach(function(monthName, index) {
        var mNum = index + 1;
        var isFutureMonth = isFutureYear || (selectedYear === currentYear && mNum > currentMonth);
        var isBeforeJoin = (selectedYear === joinYear && mNum < joinMonth) || (selectedYear < joinYear);
        var sub = state.subscriptions.find(function(s) { return s.member_id === member.id && s.year === selectedYear && s.month === mNum; });

        var monthlyFee = (member.member_type === 'Free' || isBeforeJoin) ? 0 : (parseFloat(member.monthly_fee) || 0);
        var paid = sub ? parseFloat(sub.amount_paid || 0) : 0;

        var currentMonthBokia = 0;
        var totalClaim = 0;
        var remainingDue = 0;
        var remainingDueText = '—';
        var showJanCarryover = (mNum === 1 && initialBokiaForYear > 0 && member.member_type !== 'Free');
        var receiptNo = sub && sub.receipt_no ? englishToBanglaNum(sub.receipt_no.toString()) : '';
        if (!receiptNo && sub && sub.status === 'Paid') receiptNo = '—';

        var collector = sub && sub.collector ? sub.collector : '';
        if (!collector && sub && sub.last_payment_date) {
            var matchingTx = state.transactions.find(function(t) { return t.member_id === member.id && t.date === sub.last_payment_date; });
            if (matchingTx) collector = matchingTx.created_by || matchingTx.collected_by || '';
        }

        if (isBeforeJoin) {
            remainingDueText = '—';
        } else if (isFutureMonth) {
            if (showJanCarryover) {
                currentMonthBokia = initialBokiaForYear;
            }
            if (paid > 0) {
                remainingDueText = '<span style="color: #1b5e20;">পরিশোধিত (অগ্রিম)</span>';
                totalPaidSum += paid;
                futureAdvancePaidSum += paid;
            } else {
                remainingDueText = '—';
            }
        } else {
            currentMonthBokia = Math.max(0, runningArrear);
            totalClaim = Math.max(0, runningArrear + monthlyFee);
            runningArrear = (runningArrear + monthlyFee) - paid;
            remainingDue = Math.max(0, runningArrear);

            if (member.member_type === 'Free') {
                remainingDueText = '<span style="color: #1565c0;">মওকুফ</span>';
            } else if (remainingDue > 0) {
                remainingDueText = '<span style="color: #b71c1c; font-weight: 700;">৳ ' + englishToBanglaNum(remainingDue.toFixed(0)) + '</span>';
            } else {
                remainingDueText = '<span style="color: #1b5e20; font-weight: 700;">পরিশোধিত</span>';
            }

            totalMonthlyFeeSum += monthlyFee;
            totalClaimSum += totalClaim;
            totalPaidSum += paid;
            totalRemainingDueSum = remainingDue;
        }

        var bokiaCellHtml = (currentMonthBokia > 0 && (!isFutureMonth || showJanCarryover))
            ? '<span style="color: #b71c1c; font-weight: 700;">' + englishToBanglaNum(currentMonthBokia.toFixed(0)) + '</span>'
            : '—';

        tableRows += '<tr style="' + (isFutureMonth ? 'background-color: #fafafa; color: #777;' : '') + '">' +
            '<td style="text-align: left; font-weight: bold;">' + monthName + (isFutureMonth ? ' <small style="font-weight:normal;color:#999;">(অগ্রিম)</small>' : '') + '</td>' +
            '<td>' + bokiaCellHtml + '</td>' +
            '<td>' + (!isFutureMonth && monthlyFee > 0 ? englishToBanglaNum(monthlyFee.toFixed(0)) : (isFutureMonth ? '—' : '০')) + '</td>' +
            '<td>' + (!isFutureMonth && totalClaim > 0 ? englishToBanglaNum(totalClaim.toFixed(0)) : '—') + '</td>' +
            '<td>' + (receiptNo || '—') + '</td>' +
            '<td>' + (paid > 0 ? englishToBanglaNum(paid.toFixed(0)) : '—') + '</td>' +
            '<td>' + remainingDueText + '</td>' +
            '<td>' + (collector || '—') + '</td>' +
            '</tr>';
    });

    // For a future year (e.g. 2027 printed in Dec 2026), preserve carryover arrears minus any advance paid for that year
    if (isFutureYear && member.member_type !== 'Free') {
        totalRemainingDueSum = Math.max(0, initialBokiaForYear - futureAdvancePaidSum);
    }

    var periodSubtitle = isFutureYear
        ? 'বছর: ' + englishToBanglaNum(selectedYear.toString()) + ' খ্রি: (পূর্ববর্তী জেরসহ)'
        : (isPastYear
            ? 'বছর: ' + englishToBanglaNum(selectedYear.toString()) + ' খ্রি: (বার্ষিক চূড়ান্ত)'
            : 'বছর: ' + englishToBanglaNum(selectedYear.toString()) + ' খ্রি: (বর্তমান মাস পর্যন্ত)');
    var totalRowLabel = isFutureYear ? 'সর্ব মোট (বছর শেষে)' : (isPastYear ? 'সর্ব মোট (বছর শেষে)' : 'সর্ব মোট (বর্তমান মাস পর্যন্ত)');

    // Total row: keep বকেয়া column clean (dash) on future year since carryover sits in January row; show অপরিশোধিত when due > 0
    var totalBokiaCell = isFutureYear ? '—' : (initialBokiaForYear > 0 ? englishToBanglaNum(initialBokiaForYear.toFixed(0)) : '—');
    var totalDueDisplay = member.member_type === 'Free'
        ? '<span style="color: #1565c0; font-weight: 800;">মওকুফ</span>'
        : (totalRemainingDueSum > 0
            ? '<span style="color: #b71c1c; font-weight: 800;">অপরিশোধিত<br><small style="font-size:11px;">৳ ' + englishToBanglaNum(totalRemainingDueSum.toFixed(0)) + '</small></span>'
            : '<span style="color: #1b5e20; font-weight: 800;">পরিশোধিত</span>');
    var topStatusDisplay = member.member_type === 'Free'
        ? '<span style="color:#1565c0; font-weight: 800;">মওকুফ</span>'
        : (totalRemainingDueSum > 0
            ? '<span style="color:#b71c1c; font-weight: 800;">অপরিশোধিত (৳ ' + englishToBanglaNum(totalRemainingDueSum.toFixed(0)) + ')</span>'
            : '<span style="color:#1b5e20; font-weight: 800;">পরিশোধিত</span>');
    var footerStatusDisplay = member.member_type === 'Free'
        ? '<span style="color: #1565c0; font-weight: bold;">ফ্রি সদস্য (মওকুফ)।</span>'
        : (totalRemainingDueSum > 0
            ? '<span style="color: #b71c1c; font-weight: bold;">অপরিশোধিত — সর্বমোট বকেয়া পরিমাণ ৳ ' + englishToBanglaNum(totalRemainingDueSum.toFixed(0)) + '</span>'
            : '<span style="color: #1b5e20; font-weight: bold;">বর্তমান মাস পর্যন্ত সকল চাঁদা সফলভাবে পরিশোধিত হয়েছে।</span>');

    tableRows += '<tr style="font-weight: bold; background-color: #f0f4f1; border-top: 2px solid #000;">' +
        '<td style="text-align: left;">' + totalRowLabel + '</td>' +
        '<td>' + totalBokiaCell + '</td>' +
        '<td>' + (totalMonthlyFeeSum > 0 ? englishToBanglaNum(totalMonthlyFeeSum.toFixed(0)) : (isFutureYear ? '—' : '০')) + '</td>' +
        '<td>' + (totalClaimSum > 0 ? englishToBanglaNum(totalClaimSum.toFixed(0)) : '—') + '</td>' +
        '<td></td>' +
        '<td>' + (totalPaidSum > 0 ? englishToBanglaNum(totalPaidSum.toFixed(0)) : (isFutureYear ? '—' : '০')) + '</td>' +
        '<td>' + totalDueDisplay + '</td>' +
        '<td></td>' +
        '</tr>';

    var paidWords = totalPaidSum > 0 ? numberToBanglaWords(totalPaidSum) : 'শূন্য';
    var memberNoBadge = '<span style="display:inline-block; font-weight: 800; font-size: 13px; border: 1.5px solid #0f5132; padding: 5px 12px; border-radius: 7px; background: #f4faf6; color: #0f5132; white-space: nowrap;">সদস্য নং: ' + memberNum + '</span>';

    var memberHtml = '<div class="khata-page">' +
        getPadHeaderHTML('মাসিক চাঁদা আদায় বহি (খাতা)', periodSubtitle, 'আদায়-খাতা/' + englishToBanglaNum(selectedYear.toString()), '', memberNoBadge) +
        '<div class="khata-top-info" style="display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; font-weight: bold; font-size: 13.5px; background: #fdfdfd; padding: 8px 12px; border: 1px solid #ddd; border-radius: 6px;">' +
            '<div>নাম: <span style="font-weight: normal; margin-left: 4px;">' + member.name + '</span></div>' +
            '<div>মোবাইল: <span style="font-weight: normal; margin-left: 4px;">' + (member.phone ? englishToBanglaNum(member.phone) : '—') + '</span></div>' +
            '<div>বর্তমান স্থিতি: <span style="margin-left: 4px;">' + topStatusDisplay + '</span></div>' +
        '</div>' +
        '<table><thead><tr>' +
            '<th style="width: 15%;">মাস</th>' +
            '<th style="width: 11%;">বকেয়া</th>' +
            '<th style="width: 13%;">মাসিক চাঁদা</th>' +
            '<th style="width: 12%;">মোট দাবী</th>' +
            '<th style="width: 13%;">রশিদ নম্বর</th>' +
            '<th style="width: 12%;">মোট আদায়</th>' +
            '<th style="width: 14%;">মোট বাকী / স্থিতি</th>' +
            '<th style="width: 10%;">আদায়কারী</th>' +
        '</tr></thead><tbody>' + tableRows + '</tbody></table>' +
        '<div class="khata-footer" style="margin-top: 20px; font-size: 13px; line-height: 1.8;">' +
            'উক্ত সদস্য থেকে ' + englishToBanglaNum(selectedYear.toString()) + ' সালে সর্ব মোট ' + (totalPaidSum > 0 ? englishToBanglaNum(totalPaidSum.toFixed(0)) : '০') + ' টাকা গ্রহণ করা হয়েছে। (কথায়: ' + paidWords + ' টাকা)<br>' +
            '<strong>বর্তমান হিসাব স্থিতি:</strong> ' + footerStatusDisplay +
        '</div>' +
        '<div class="khata-signatures" style="display: flex; justify-content: space-between; margin-top: 40px; font-weight: bold; font-size: 13px;">' +
            '<div style="border-top: 1px solid #000; padding-top: 5px; width: 140px; text-align: center;">কোষাধ্যক্ষ</div>' +
            '<div style="border-top: 1px solid #000; padding-top: 5px; width: 140px; text-align: center;">সাধারণ সম্পাদক</div>' +
            '<div style="border-top: 1px solid #000; padding-top: 5px; width: 140px; text-align: center;">সভাপতি</div>' +
        '</div>' +
        '</div>';

    // Open print window
    var printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
        alert("পপ-আপ ব্লক করা আছে। অনুগ্রহ করে ব্রাউজারে এই সাইটের জন্য পপ-আপ অনুমতি দিন এবং আবার চেষ্টা করুন।");
        return;
    }

    printWindow.document.write('<!DOCTYPE html>' +
    '<html lang="bn"><head><meta charset="UTF-8">' +
    '<title>' + member.name + ' - বাৎসরিক বিবরণী ' + englishToBanglaNum(selectedYear.toString()) + '</title>' +
    '<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">' +
    '<style>' +
    '* { margin: 0; padding: 0; box-sizing: border-box; }' +
    'body { font-family: "Hind Siliguri", "Noto Sans Bengali", "SolaimanLipi", Arial, sans-serif; font-size: 13px; color: #000; background: #fff; }' +
    '@page { size: A4 portrait; margin: 15mm 15mm 20mm 15mm; }' +
    getPadCSS() +
    '.khata-page { width: 100%; padding: 0; }' +
    'table { width: 100%; border-collapse: collapse; table-layout: fixed; }' +
    'th, td { border: 1px solid #000; padding: 6px 4px; text-align: center; vertical-align: middle; word-wrap: break-word; }' +
    'thead tr { background-color: #d6e4d6; }' +
    'th { font-size: 12px; font-weight: 700; }' +
    'tbody tr:nth-child(even) { background-color: #f9f9f9; }' +
    '@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }' +
    '</style></head><body>' + memberHtml + '</body></html>');

    printWindow.document.close();
    printWindow.focus();
    setTimeout(function() { printWindow.print(); }, 900);
}

// Close dropdown when clicking outside
document.addEventListener('click', function(e) {
    var dropdown = document.getElementById('adminMemberDropdownList');
    var searchInput = document.getElementById('adminMemberSearchInput');
    if (dropdown && searchInput && !dropdown.contains(e.target) && e.target !== searchInput) {
        dropdown.style.display = 'none';
    }
});

function generateAllMembersKhata() {
    const yearSelectAdmin = document.getElementById('adayKhataYearSelect');
    const yearSelectMake = document.getElementById('khataMakeYear');
    let selectedYear = new Date().getFullYear();
    if (yearSelectAdmin && yearSelectAdmin.value) {
        selectedYear = parseInt(yearSelectAdmin.value);
    } else if (yearSelectMake && yearSelectMake.value) {
        selectedYear = parseInt(yearSelectMake.value);
    }
    
    // Approved active members
    const approvedActiveMembers = state.members.filter(m => {
        if (!m) return false;
        const st = (m.status || '').toLowerCase();
        return (st === 'active' || st === 'suspended' || st === '') && !m.delete_requested && !m.is_deleted;
    });

    if (approvedActiveMembers.length === 0) {
        alert("খাতা তৈরি করার জন্য কোনো অনুমোদিত সক্রিয় সদস্য পাওয়া যায়নি!");
        return;
    }
    
    // Sort members numerically by realIndex/ID
    const activeMembers = [...approvedActiveMembers];
    activeMembers.sort((a, b) => {
        const indexA = state.members.findIndex(m => m.id === a.id);
        const indexB = state.members.findIndex(m => m.id === b.id);
        return indexA - indexB;
    });
    
    let htmlContent = '';
    const months = ['জানুয়ারি', 'ফেব্রুয়ারী', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1; // 1 to 12

    const mosqueName = state.settings.mosque_name || state.settings.mosqueName || DEFAULT_SETTINGS.mosque_name || 'মসজিদের নাম';
    const mosqueAddress = state.settings.mosque_address || state.settings.address || DEFAULT_SETTINGS.mosque_address || '';
    const logoSrc = state.settings.logo_base64 || state.settings.logoData || '';
    
    activeMembers.forEach(member => {
        const realIndex = state.members.findIndex(m => m.id === member.id) + 1;
        const memberNum = englishToBanglaNum(String(realIndex).padStart(2, '0'));
        
        let tableRows = '';
        let totalMonthlyFeeSum = 0;
        let totalClaimSum = 0;
        let totalPaidSum = 0;
        let totalRemainingDueSum = 0;

        // Opening arrears computation prior to selectedYear
        let runningArrear = parseFloat(member.opening_arrears || 0);
        const joinParts = (member.join_date || '2025-01-01').split('-');
        const joinYear = parseInt(joinParts[0]) || 2025;
        const joinMonth = parseInt(joinParts[1]) || 1;

        if (joinYear < selectedYear) {
            for (let y = joinYear; y < selectedYear; y++) {
                const sM = y === joinYear ? joinMonth : 1;
                for (let m = sM; m <= 12; m++) {
                    const sub = state.subscriptions.find(s => s.member_id === member.id && s.year === y && s.month === m);
                    const fee = member.member_type === 'Free' ? 0 : (parseFloat(member.monthly_fee) || 0);
                    const paid = sub ? parseFloat(sub.amount_paid || 0) : 0;
                    runningArrear = (runningArrear + fee) - paid;
                }
            }
        }

        const isFutureYear = selectedYear > currentYear;
        const isPastYear = selectedYear < currentYear;
        let initialBokiaForYear = member.member_type === 'Free' ? 0 : Math.max(0, runningArrear);
        let futureAdvancePaidSum = 0;

        months.forEach((monthName, index) => {
            const mNum = index + 1;
            const isFutureMonth = isFutureYear || (selectedYear === currentYear && mNum > currentMonth);
            const isBeforeJoin = (selectedYear === joinYear && mNum < joinMonth) || (selectedYear < joinYear);
            const sub = state.subscriptions.find(s => s.member_id === member.id && s.year === selectedYear && s.month === mNum);
            
            let monthlyFee = (member.member_type === 'Free' || isBeforeJoin) ? 0 : (parseFloat(member.monthly_fee) || 0);
            let paid = sub ? parseFloat(sub.amount_paid || 0) : 0;

            let currentMonthBokia = 0;
            let totalClaim = 0;
            let remainingDue = 0;
            let remainingDueText = '—';
            const showJanCarryover = (mNum === 1 && initialBokiaForYear > 0 && member.member_type !== 'Free');
            let receiptNo = sub && sub.receipt_no ? englishToBanglaNum(sub.receipt_no.toString()) : '';
            if (!receiptNo && sub && sub.status === 'Paid') receiptNo = '—';

            let collector = sub && sub.collector ? sub.collector : '';
            if (!collector && sub && sub.last_payment_date) {
                const matchingTx = state.transactions.find(t => t.member_id === member.id && t.date === sub.last_payment_date);
                if (matchingTx) collector = matchingTx.created_by || matchingTx.collected_by || '';
            }

            if (isBeforeJoin) {
                remainingDueText = '—';
            } else if (isFutureMonth) {
                // Show previous year's carryover arrears in January's বকেয়া column
                if (showJanCarryover) {
                    currentMonthBokia = initialBokiaForYear;
                }
                if (paid > 0) {
                    remainingDueText = '<span style="color: #1b5e20;">পরিশোধিত (অগ্রিম)</span>';
                    totalPaidSum += paid;
                    futureAdvancePaidSum += paid;
                } else {
                    remainingDueText = '—';
                }
            } else {
                // Past and Current Months: calculate claims and arrears
                currentMonthBokia = Math.max(0, runningArrear);
                totalClaim = Math.max(0, runningArrear + monthlyFee);
                runningArrear = (runningArrear + monthlyFee) - paid;
                remainingDue = Math.max(0, runningArrear);

                if (member.member_type === 'Free') {
                    remainingDueText = '<span style="color: #1565c0;">মওকুফ</span>';
                } else if (remainingDue > 0) {
                    remainingDueText = `<span style="color: #b71c1c; font-weight: 700;">৳ ${englishToBanglaNum(remainingDue.toFixed(0))}</span>`;
                } else {
                    remainingDueText = '<span style="color: #1b5e20; font-weight: 700;">পরিশোধিত</span>';
                }

                totalMonthlyFeeSum += monthlyFee;
                totalClaimSum += totalClaim;
                totalPaidSum += paid;
                totalRemainingDueSum = remainingDue;
            }

            const bokiaCellHtml = (currentMonthBokia > 0 && (!isFutureMonth || showJanCarryover))
                ? `<span style="color: #b71c1c; font-weight: 700;">${englishToBanglaNum(currentMonthBokia.toFixed(0))}</span>`
                : '—';

            tableRows += `
                <tr style="${isFutureMonth ? 'background-color: #fafafa; color: #777;' : ''}">
                    <td style="text-align: left; font-weight: bold;">${monthName} ${isFutureMonth ? '<small style="font-weight:normal;color:#999;">(অগ্রিম)</small>' : ''}</td>
                    <td>${bokiaCellHtml}</td>
                    <td>${!isFutureMonth && monthlyFee > 0 ? englishToBanglaNum(monthlyFee.toFixed(0)) : (isFutureMonth ? '—' : '০')}</td>
                    <td>${!isFutureMonth && totalClaim > 0 ? englishToBanglaNum(totalClaim.toFixed(0)) : '—'}</td>
                    <td>${receiptNo || '—'}</td>
                    <td>${paid > 0 ? englishToBanglaNum(paid.toFixed(0)) : '—'}</td>
                    <td>${remainingDueText}</td>
                    <td>${collector || '—'}</td>
                </tr>
            `;
        });
        
        // For future year (e.g. 2027 printed in Dec 2026), preserve carryover arrears minus any advance paid for that year
        if (isFutureYear && member.member_type !== 'Free') {
            totalRemainingDueSum = Math.max(0, initialBokiaForYear - futureAdvancePaidSum);
        }

        const periodSubtitle = isFutureYear
            ? `বছর: ${englishToBanglaNum(selectedYear.toString())} খ্রি: (পূর্ববর্তী জেরসহ)`
            : (isPastYear
                ? `বছর: ${englishToBanglaNum(selectedYear.toString())} খ্রি: (বার্ষিক চূড়ান্ত)`
                : `বছর: ${englishToBanglaNum(selectedYear.toString())} খ্রি: (বর্তমান মাস পর্যন্ত)`);
        const totalRowLabel = isFutureYear ? 'সর্ব মোট (বছর শেষে)' : (isPastYear ? 'সর্ব মোট (বছর শেষে)' : 'সর্ব মোট (বর্তমান মাস পর্যন্ত)');
        const totalBokiaCell = isFutureYear ? '—' : (initialBokiaForYear > 0 ? englishToBanglaNum(initialBokiaForYear.toFixed(0)) : '—');

        const totalDueDisplay = member.member_type === 'Free'
            ? `<span style="color: #1565c0; font-weight: 800;">মওকুফ</span>`
            : (totalRemainingDueSum > 0 
                ? `<span style="color: #b71c1c; font-weight: 800;">অপরিশোধিত<br><small style="font-size:11px;">৳ ${englishToBanglaNum(totalRemainingDueSum.toFixed(0))}</small></span>` 
                : `<span style="color: #1b5e20; font-weight: 800;">পরিশোধিত</span>`);
        const topStatusDisplay = member.member_type === 'Free'
            ? `<span style="color:#1565c0; font-weight: 800;">মওকুফ</span>`
            : (totalRemainingDueSum > 0
                ? `<span style="color:#b71c1c; font-weight: 800;">অপরিশোধিত (৳ ${englishToBanglaNum(totalRemainingDueSum.toFixed(0))})</span>`
                : `<span style="color:#1b5e20; font-weight: 800;">পরিশোধিত</span>`);
        const footerStatusDisplay = member.member_type === 'Free'
            ? `<span style="color: #1565c0; font-weight: bold;">ফ্রি সদস্য (মওকুফ)।</span>`
            : (totalRemainingDueSum > 0
                ? `<span style="color: #b71c1c; font-weight: bold;">অপরিশোধিত — সর্বমোট বকেয়া পরিমাণ ৳ ${englishToBanglaNum(totalRemainingDueSum.toFixed(0))}</span>`
                : `<span style="color: #1b5e20; font-weight: bold;">বর্তমান মাস পর্যন্ত সকল চাঁদা সফলভাবে পরিশোধিত হয়েছে।</span>`);

        tableRows += `
            <tr style="font-weight: bold; background-color: #f0f4f1; border-top: 2px solid #000;">
                <td style="text-align: left;">${totalRowLabel}</td>
                <td>${totalBokiaCell}</td>
                <td>${totalMonthlyFeeSum > 0 ? englishToBanglaNum(totalMonthlyFeeSum.toFixed(0)) : (isFutureYear ? '—' : '০')}</td>
                <td>${totalClaimSum > 0 ? englishToBanglaNum(totalClaimSum.toFixed(0)) : '—'}</td>
                <td></td>
                <td>${totalPaidSum > 0 ? englishToBanglaNum(totalPaidSum.toFixed(0)) : (isFutureYear ? '—' : '০')}</td>
                <td>${totalDueDisplay}</td>
                <td></td>
            </tr>
        `;
        
        const paidWords = totalPaidSum > 0 ? numberToBanglaWords(totalPaidSum) : 'শূন্য';
        const memberNoBadge = `<span style="display:inline-block; font-weight: 800; font-size: 13px; border: 1.5px solid #0f5132; padding: 5px 12px; border-radius: 7px; background: #f4faf6; color: #0f5132; white-space: nowrap;">সদস্য নং: ${memberNum}</span>`;

        const memberHtml = `
            <div class="khata-page">
                ${getPadHeaderHTML('মাসিক চাঁদা আদায় বহি (খাতা)', periodSubtitle, 'আদায়-খাতা/' + englishToBanglaNum(selectedYear.toString()), '', memberNoBadge)}
                
                <div class="khata-top-info" style="display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; font-weight: bold; font-size: 13.5px; background: #fdfdfd; padding: 8px 12px; border: 1px solid #ddd; border-radius: 6px;">
                    <div>নাম: <span style="font-weight: normal; margin-left: 4px;">${member.name}</span></div>
                    <div>মোবাইল: <span style="font-weight: normal; margin-left: 4px;">${member.phone ? englishToBanglaNum(member.phone) : '—'}</span></div>
                    <div>বর্তমান স্থিতি: <span style="margin-left: 4px;">${topStatusDisplay}</span></div>
                </div>
                
                <table>
                    <thead>
                        <tr>
                            <th style="width: 15%;">মাস</th>
                            <th style="width: 11%;">বকেয়া</th>
                            <th style="width: 13%;">মাসিক চাঁদা</th>
                            <th style="width: 12%;">মোট দাবী</th>
                            <th style="width: 13%;">রশিদ নম্বর</th>
                            <th style="width: 12%;">মোট আদায়</th>
                            <th style="width: 14%;">মোট বাকী / স্থিতি</th>
                            <th style="width: 10%;">আদায়কারী</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tableRows}
                    </tbody>
                </table>
                
                <div class="khata-footer" style="margin-top: 20px; font-size: 13px; line-height: 1.8;">
                    উক্ত সদস্য থেকে ${englishToBanglaNum(selectedYear.toString())} সালে সর্ব মোট ${totalPaidSum > 0 ? englishToBanglaNum(totalPaidSum.toFixed(0)) : '০'} টাকা গ্রহণ করা হয়েছে। (কথায়: ${paidWords} টাকা)<br>
                    <strong>বর্তমান হিসাব স্থিতি:</strong> ${footerStatusDisplay}
                </div>
                
                <div class="khata-signatures" style="display: flex; justify-content: space-between; margin-top: 40px; font-weight: bold; font-size: 13px;">
                    <div style="border-top: 1px solid #000; padding-top: 5px; width: 140px; text-align: center;">কোষাধ্যক্ষ</div>
                    <div style="border-top: 1px solid #000; padding-top: 5px; width: 140px; text-align: center;">সাধারণ সম্পাদক</div>
                    <div style="border-top: 1px solid #000; padding-top: 5px; width: 140px; text-align: center;">সভাপতি</div>
                </div>
            </div>
        `;
        
        htmlContent += memberHtml;
    });
    
    // ── Open a clean A4 print window (no mobile-frame influence) ──
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
        alert("পপ-আপ ব্লক করা আছে। অনুগ্রহ করে ব্রাউজারে এই সাইটের জন্য পপ-আপ অনুমতি দিন এবং আবার চেষ্টা করুন।");
        return;
    }

    printWindow.document.write(`<!DOCTYPE html>
<html lang="bn">
<head>
    <meta charset="UTF-8">
    <title>আদায় খাতা - ${englishToBanglaNum(selectedYear.toString())} খ্রি:</title>
    <link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: 'Hind Siliguri', 'Noto Sans Bengali', 'SolaimanLipi', Arial, sans-serif;
            font-size: 13px;
            color: #000;
            background: #fff;
        }
        @page { size: A4 portrait; margin: 15mm 15mm 20mm 15mm; }
        ${getPadCSS()}

        .khata-page {
            width: 100%;
            page-break-after: always;
            padding: 0;
        }
        .khata-page:last-child { page-break-after: auto; }

        .khata-header {
            display: flex;
            align-items: flex-start;
            justify-content: center;
            position: relative;
            border-bottom: 2px solid #000;
            padding-bottom: 10px;
            margin-bottom: 12px;
            min-height: 80px;
        }
        .khata-logo {
            position: absolute; left: 0; top: 0;
            width: 68px; height: 68px; object-fit: contain;
        }
        .khata-title-block { text-align: center; }
        .khata-title-block h2 { font-size: 20px; font-weight: 700; margin-bottom: 3px; }
        .khata-title-block p { font-size: 12px; color: #444; margin-bottom: 3px; }
        .khata-title-block h3 {
            font-size: 16px; font-weight: 700; margin-bottom: 4px;
            border-bottom: 1px solid #555; display: inline-block; padding-bottom: 2px;
        }
        .year-text { font-size: 14px; font-weight: 700; color: #000; }
        .khata-serial {
            position: absolute; right: 0; top: 0;
            font-size: 13px; font-weight: 700;
            border: 1px solid #000; padding: 4px 10px; border-radius: 4px;
        }

        .khata-member-info {
            display: flex; justify-content: space-between;
            font-size: 14px; margin-bottom: 10px;
            padding: 6px 0; border-bottom: 1px dashed #888;
        }

        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th, td {
            border: 1px solid #000; padding: 6px 4px;
            text-align: center; vertical-align: middle; word-wrap: break-word;
        }
        thead tr { background-color: #d6e4d6; }
        th { font-size: 12px; font-weight: 700; }
        tbody tr:nth-child(even) { background-color: #f9f9f9; }
        .total-row { background-color: #e8e8e8 !important; font-weight: 700; }

        .khata-footer {
            margin-top: 18px; font-size: 13px; line-height: 1.9;
            border-top: 1px dashed #888; padding-top: 10px;
        }
        .khata-signatures {
            display: flex; justify-content: space-between; margin-top: 40px;
        }
        .sig-box {
            text-align: center; width: 160px;
            border-top: 1px solid #000; padding-top: 5px;
            font-size: 13px; font-weight: 700;
        }
        @media print {
            body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
    </style>
</head>
<body>
${htmlContent}
</body>
</html>`);

    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); }, 900);
}

// ==========================================
// Print Individual Member Statement / Yearly Report (A4 Layout)
// ==========================================
function generateYearlyPrintReport(targetMemberId) {
    try {
        const memberId = targetMemberId || state.activeMemberId;
        const member = (state.members || []).find(m => m.id === memberId);
        
        if (!member) {
            alert("কোনো সদস্য নির্বাচন করা হয়নি!");
            return;
        }

        const mosqueName = state.settings.mosque_name || state.settings.mosqueName || (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS.mosque_name : 'মসজিদের নাম');
        const mosqueAddress = state.settings.mosque_address || state.settings.address || (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS.mosque_address : '');
        const logoSrc = state.settings.logo_base64 || state.settings.logoData || '';
        const printDate = new Date().toLocaleDateString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric' });

        const totalDue = calculateMemberTotalDue(member.id);
        const advanceBal = getMemberAdvanceBalance(member.id);
        const openingArrears = parseFloat(member.opening_arrears || 0);

        // Get all transactions for this member
        const memberTxList = (state.transactions || [])
            .filter(t => t.member_id === member.id && t.transaction_type === 'INCOME')
            .sort((a, b) => new Date(a.date) - new Date(b.date));

        let totalPaidAllTime = memberTxList.reduce((sum, t) => sum + parseFloat(t.amount || 0), 0);

        // Build Month-by-Month Subscription Payment Table
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth() + 1;
        const joinParts = (member.join_date || '2025-01-01').split('-');
        const joinYear = parseInt(joinParts[0]) || 2025;
        const joinMonth = parseInt(joinParts[1]) || 1;

        let monthGridRowsHtml = '';
        for (let y = joinYear; y <= currentYear; y++) {
            let yearTotalExpected = 0;
            let yearTotalPaid = 0;
            let cellsHtml = '';

            for (let m = 1; m <= 12; m++) {
                const isBeforeJoin = (y === joinYear && m < joinMonth);
                const isFutureMonth = (y > currentYear) || (y === currentYear && m > currentMonth);
                
                if (isBeforeJoin) {
                    cellsHtml += `<td style="text-align:center; color:#999; background:#f5f5f5; font-size:10px;">—</td>`;
                    continue;
                }

                const fee = parseFloat(member.monthly_fee || 0);
                const sub = (state.subscriptions || []).find(s => s.member_id === member.id && s.year === y && s.month === m);
                const paid = sub ? parseFloat(sub.amount_paid || 0) : 0;

                if (!isFutureMonth) {
                    yearTotalExpected += fee;
                    yearTotalPaid += paid;
                }

                let cellBg = '#ffffff';
                let cellText = '৳ ০';
                let statusStyle = 'color:#b71c1c; font-weight:bold;';

                if (isFutureMonth) {
                    if (paid > 0) {
                        cellBg = '#e8f5e9';
                        cellText = `৳ ${englishToBanglaNum(paid.toFixed(0))}`;
                        statusStyle = 'color:#2e7d32; font-weight:bold;';
                    } else {
                        cellBg = '#fafafa';
                        cellText = '—';
                        statusStyle = 'color:#999;';
                    }
                } else if (member.member_type === 'Free') {
                    cellBg = '#e8f5e9';
                    cellText = 'মওকুফ';
                    statusStyle = 'color:#2e7d32; font-weight:bold;';
                } else if (paid >= fee) {
                    cellBg = '#e8f5e9';
                    cellText = `৳ ${englishToBanglaNum(paid.toFixed(0))}`;
                    statusStyle = 'color:#2e7d32; font-weight:bold;';
                } else if (paid > 0) {
                    cellBg = '#fffde7';
                    cellText = `৳ ${englishToBanglaNum(paid.toFixed(0))}`;
                    statusStyle = 'color:#f57f17; font-weight:bold;';
                } else {
                    cellBg = '#ffebee';
                    cellText = 'অনাদায়ী';
                    statusStyle = 'color:#c62828; font-weight:bold; font-size:10px;';
                }

                cellsHtml += `<td style="text-align:center; background:${cellBg}; ${statusStyle} font-size:11px; padding:6px 2px;">${cellText}</td>`;
            }

            const yearNetDue = Math.max(0, yearTotalExpected - yearTotalPaid);

            monthGridRowsHtml += `<tr>
                <td style="text-align:center; font-weight:bold; background:#f0f4f0; font-size:11px;">${englishToBanglaNum(y.toString())} খ্রি:</td>
                ${cellsHtml}
                <td style="text-align:right; font-weight:bold; color:#1b5e20; background:#f1f8f1; font-size:11px;">৳ ${englishToBanglaNum(yearTotalPaid.toFixed(0))}</td>
                <td style="text-align:right; font-weight:bold; color:${yearNetDue > 0 ? '#b71c1c' : '#2e7d32'}; background:${yearNetDue > 0 ? '#fff5f5' : '#f1f8f1'}; font-size:11px;">${yearNetDue > 0 ? '৳ ' + englishToBanglaNum(yearNetDue.toFixed(0)) : 'পরিশোধিত'}</td>
            </tr>`;
        }

        // Build Transaction History Rows
        let txRowsHtml = '';
        if (memberTxList.length === 0) {
            txRowsHtml = `<tr><td colspan="6" style="text-align:center; padding:15px; color:#777;">এখনো কোনো নগদ/ব্যাংক রশিদের চাঁদা পরিশোধ এন্ট্রি পাওয়া যায়নি।</td></tr>`;
        } else {
            memberTxList.forEach((tx, idx) => {
                const dateBN = formatDate(tx.date);
                const receiptBN = tx.receipt_no ? englishToBanglaNum(tx.receipt_no) : '—';
                const modeBN = (tx.payment_mode === 'BANK' || tx.payment_method === 'BANK') ? 'ব্যাংক' : 'নগদ';
                const amtBN = englishToBanglaNum(parseFloat(tx.amount || 0).toFixed(2));
                txRowsHtml += `<tr>
                    <td style="text-align:center;">${englishToBanglaNum((idx + 1).toString())}</td>
                    <td style="text-align:center;">${dateBN}</td>
                    <td style="text-align:center; font-weight:bold; color:#1565c0;">${receiptBN}</td>
                    <td style="text-align:left;">${tx.description || 'মাসিক চাঁদা পরিশোধ'}</td>
                    <td style="text-align:center;">${modeBN}</td>
                    <td style="text-align:right; font-weight:bold; color:#2e7d32;">৳ ${amtBN}</td>
                </tr>`;
            });
        }

        const memberRoleLabel = member.committee_role || (member.member_type === 'Poor' ? 'দরিদ্র সদস্য' : member.member_type === 'Free' ? 'ফ্রি সদস্য (মওকুফ)' : 'সাধারণ সদস্য');
        
        const realIndex = (state.members || []).findIndex(m => m.id === member.id) + 1;
        let cleanMemberNo = '';
        if (member.member_no && !String(member.member_no).includes('bulk') && !String(member.member_no).includes('member-')) {
            cleanMemberNo = String(member.member_no);
        } else {
            cleanMemberNo = String(realIndex > 0 ? realIndex : 1).padStart(2, '0');
        }
        const memberNumBN = englishToBanglaNum(cleanMemberNo);

        const htmlContent = `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8">
<title>${mosqueName} — ${member.name}-এর বাৎসরিক বিবরণী</title>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', 'SolaimanLipi', Arial, sans-serif; font-size: 11px; color: #000; background: #fff; padding: 10mm; }
  @page { size: A4 portrait; margin: 10mm; }
  
  .header-container { display: flex; align-items: center; position: relative; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 12px; min-height: 75px; }
  .logo-container { position: absolute; left: 0; top: 0; width: 68px; height: 68px; border-radius: 50%; background: #ffffff; border: 1.5px solid #ddd; box-shadow: 0 2px 5px rgba(0,0,0,0.1); display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 3px; }
  .logo-container img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; }
  .title-block { text-align: center; flex: 1; }
  .title-block h1 { font-size: 18px; font-weight: 800; margin-bottom: 2px; }
  .title-block p { font-size: 11px; color: #333; margin-bottom: 2px; }
  .title-block h2 { font-size: 14px; font-weight: 700; display: inline-block; border-bottom: 1px solid #333; padding-bottom: 2px; margin-top: 4px; }
  .print-date { position: absolute; right: 0; top: 0; font-size: 10px; color: #555; text-align: right; }

  .member-card { background: #f8faf8; border: 1px solid #c8e6c9; border-radius: 8px; padding: 10px 14px; margin-bottom: 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 11px; }
  .member-card div { margin-bottom: 3px; }
  .member-card strong { color: #1b5e20; }

  .summary-boxes { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-bottom: 14px; }
  .sbox { border-radius: 6px; padding: 8px; text-align: center; border: 1px solid #ccc; }
  .sbox.due { background: #ffebee; border-color: #ef5350; }
  .sbox.adv { background: #e8f5e9; border-color: #66bb6a; }
  .sbox.paid { background: #e3f2fd; border-color: #42a5f5; }
  .sbox .lbl { font-size: 10px; color: #555; margin-bottom: 2px; }
  .sbox .val { font-size: 14px; font-weight: 800; }

  .section-title { font-size: 12px; font-weight: 700; color: #2e7d32; margin-bottom: 6px; border-left: 4px solid #2e7d32; padding-left: 6px; }

  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 10px; }
  th, td { border: 1px solid #444; padding: 5px 4px; vertical-align: middle; }
  th { background: #f0f4f0; font-weight: 700; text-align: center; }

  .sigs { display: flex; justify-content: space-between; margin-top: 35px; }
  .sig { text-align: center; width: 150px; border-top: 1px solid #000; padding-top: 5px; font-size: 11px; font-weight: 700; }

  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  ${getPadCSS()}
</style>
</head>
<body>

${getPadHeaderHTML(`${member.name}-এর বাৎসরিক ও ব্যক্তিগত বিবরণী`, `পদবী / ধরন: ${memberRoleLabel}`, 'সদস্য/' + memberNumBN, printDate)}

<div class="member-card">
  <div><strong>সদস্যের নাম:</strong> ${member.name}</div>
  <div><strong>সদস্য নং:</strong> ${memberNumBN}</div>
  <div><strong>মোবাইল নম্বর:</strong> ${englishToBanglaNum(member.phone || '—')}</div>
  <div><strong>পদবী / সদস্যের ধরণ:</strong> ${memberRoleLabel}</div>
  <div><strong>ঠিকানা:</strong> ${member.address || '—'}</div>
  <div><strong>মাসিক চাঁদার হার:</strong> ৳ ${englishToBanglaNum(parseFloat(member.monthly_fee || 0).toFixed(2))}</div>
  <div><strong>যোগদানের তারিখ:</strong> ${formatDate(member.join_date || '2025-01-01')}</div>
  <div><strong>বিগত বছরের বকেয়া:</strong> ৳ ${englishToBanglaNum(openingArrears.toFixed(2))}</div>
</div>

<div class="summary-boxes">
  <div class="sbox due">
    <div class="lbl">বর্তমান মোট বকেয়া</div>
    <div class="val" style="color: #b71c1c;">৳ ${englishToBanglaNum(totalDue.toFixed(2))}</div>
  </div>
  <div class="sbox adv">
    <div class="lbl">অগ্রিম জমা ব্যালেন্স</div>
    <div class="val" style="color: #1b5e20;">৳ ${englishToBanglaNum(advanceBal.toFixed(2))}</div>
  </div>
  <div class="sbox paid">
    <div class="lbl">সর্বমোট পরিশোধিত চাঁদা</div>
    <div class="val" style="color: #0d47a1;">৳ ${englishToBanglaNum(totalPaidAllTime.toFixed(2))}</div>
  </div>
</div>

<div class="section-title">📅 মাসভিত্তিক চাঁদা পরিশোধ স্ট্যাটাস</div>
<table>
  <thead>
    <tr>
      <th style="width: 10%;">বছর</th>
      <th>জানু</th><th>ফেব্রু</th><th>মার্চ</th><th>এপ্রিল</th><th>মে</th><th>জুন</th>
      <th>জুলাই</th><th>আগস্ট</th><th>সেপ্টে</th><th>অক্টো</th><th>নভে</th><th>ডিসে</th>
      <th style="width: 11%;">আদায়</th>
      <th style="width: 11%;">বকেয়া</th>
    </tr>
  </thead>
  <tbody>
    ${monthGridRowsHtml}
  </tbody>
</table>

<div class="section-title">🧾 রশিদের মাধ্যমে পরিশোধিত চাঁদার তারিখভিত্তিক ইতিহাস</div>
<table>
  <thead>
    <tr>
      <th style="width: 6%;">ক্রমিক</th>
      <th style="width: 14%;">তারিখ</th>
      <th style="width: 16%;">রশিদ নং</th>
      <th style="width: 36%; text-align: left;">বিবরণ</th>
      <th style="width: 12%;">মাধ্যম</th>
      <th style="width: 16%; text-align: right;">পরিমাণ (৳)</th>
    </tr>
  </thead>
  <tbody>
    ${txRowsHtml}
  </tbody>
</table>

<div class="sigs">
  <div class="sig">সদস্যের স্বাক্ষর</div>
  <div class="sig">কোষাধ্যক্ষের স্বাক্ষর</div>
  <div class="sig">সভাপতি / সাধারণ সম্পাদক</div>
</div>

</body>
</html>`;

        const printWindow = window.open('', '_blank', 'width=920,height=750');
        if (!printWindow) {
            alert("পপ-আপ ব্লক করা আছে। অনুগ্রহ করে ব্রাউজারে পপ-আপ অনুমতি দিন।");
            return;
        }

        printWindow.document.write(htmlContent);
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => {
            printWindow.print();
        }, 800);

    } catch (err) {
        console.error("Error in generateYearlyPrintReport: ", err);
        alert("বাৎসরিক বিবরণী তৈরি করার সময় ত্রুটি হয়েছে: " + err.message);
    }
}

// 1. Print General Member Directory & Register (A4 Layout)
// Column Layout: সদস্য নং | নাম | পদবী | মোবাইল | স্বাক্ষর | মন্তব্য
// ==========================================
function printAllMembersList() {
    const searchVal = (document.getElementById('memberSearchInput')?.value || '').toLowerCase();
    
    const approvedActiveMembers = state.members.filter(m => {
        if (!m) return false;
        const st = (m.status || '').toLowerCase();
        return (st === 'active' || st === 'suspended' || st === '') && !m.delete_requested && !m.is_deleted;
    });

    const filteredMembers = approvedActiveMembers.filter(m => {
        const memberDue = calculateMemberTotalDue(m.id);
        const realIndex = state.members.findIndex(member => member.id === m.id) + 1;
        const displayNum = String(realIndex).padStart(2, '0');
        const displayNumBN = englishToBanglaNum(displayNum);
        
        const matchesSearch = !searchVal || 
                              m.name.toLowerCase().includes(searchVal) || 
                              (m.phone && m.phone.includes(searchVal)) ||
                              displayNum.includes(searchVal) ||
                              displayNumBN.includes(searchVal) ||
                              m.id.includes(searchVal);
                              
        if (!matchesSearch) return false;

        if (state.memberFilter === 'due') return memberDue > 0;
        if (state.memberFilter !== 'all' && m.member_type !== state.memberFilter) return false;

        return true;
    });

    if (filteredMembers.length === 0) {
        alert("প্রিন্ট করার জন্য কোনো সদস্য পাওয়া যায়নি!");
        return;
    }

    // Sort numerically by real Index
    filteredMembers.sort((a, b) => {
        const indexA = state.members.findIndex(m => m.id === a.id);
        const indexB = state.members.findIndex(m => m.id === b.id);
        return indexA - indexB;
    });

    let filterText = 'সকল সদস্য';
    if (state.memberFilter === 'due') filterText = 'বকেয়া সদস্য';
    else if (state.memberFilter === 'General') filterText = 'সাধারণ সদস্য';
    else if (state.memberFilter === 'Poor') filterText = 'দরিদ্র সদস্য';
    else if (state.memberFilter === 'Free') filterText = 'ফ্রি সদস্য';

    let tableRows = '';

    filteredMembers.forEach((m) => {
        const realIndex = state.members.findIndex(member => member.id === m.id) + 1;
        const displayNum = String(realIndex).padStart(2, '0');

        // Determine designation/committee role
        let designation = 'সাধারণ সদস্য';
        if (state.committee && Array.isArray(state.committee)) {
            const comMember = state.committee.find(c => c.member_id === m.id || c.name === m.name);
            if (comMember && comMember.role) {
                designation = comMember.role;
            }
        }
        if (designation === 'সাধারণ সদস্য') {
            if (m.member_type === 'Poor') designation = 'দরিদ্র সদস্য';
            else if (m.member_type === 'Free') designation = 'ফ্রি সদস্য';
        }

        tableRows += `
            <tr>
                <td style="text-align: center; font-weight: bold;">${englishToBanglaNum(displayNum)}</td>
                <td style="text-align: left; font-weight: bold;">${m.name}</td>
                <td style="text-align: center;">${designation}</td>
                <td style="text-align: center;">${m.phone ? englishToBanglaNum(m.phone) : '—'}</td>
                <td style="text-align: center; min-width: 80px;"></td>
                <td style="text-align: center; min-width: 80px;"></td>
            </tr>
        `;
    });

    const printDate = new Date().toLocaleDateString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric' });
    const mosqueName = state.settings.mosque_name || state.settings.mosqueName || DEFAULT_SETTINGS.mosque_name || 'মসজিদের নাম';
    const mosqueAddress = state.settings.mosque_address || state.settings.address || DEFAULT_SETTINGS.mosque_address || '';
    const logoSrc = state.settings.logo_base64 || state.settings.logoData || '';

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) { alert("পপ-আপ ব্লক করা আছে। অনুগ্রহ করে ব্রাউজারে পপ-আপ অনুমতি দিন।"); return; }

    printWindow.document.write(`<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8">
<title>${mosqueName} — সদস্য রেজিস্টার (${filterText})</title>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', 'SolaimanLipi', Arial, sans-serif; font-size: 13px; color: #000; background: #fff; }
  @page { size: A4 portrait; margin: 15mm 15mm 20mm 15mm; }
  .header { display: flex; align-items: flex-start; justify-content: center; position: relative; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 14px; min-height: 75px; }
  .logo { position: absolute; left: 0; top: 0; width: 68px; height: 68px; object-fit: contain; }
  .title-block { text-align: center; }
  .title-block h2 { font-size: 20px; font-weight: 700; margin-bottom: 3px; }
  .title-block p { font-size: 12px; color: #444; margin-bottom: 3px; }
  .title-block h3 { font-size: 15px; font-weight: 700; margin-top: 4px; border-bottom: 1px solid #555; display: inline-block; padding-bottom: 2px; }
  .print-date { position: absolute; right: 0; top: 0; font-size: 11px; color: #555; text-align: right; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 20px; table-layout: fixed; }
  th, td { border: 1px solid #000; padding: 8px 6px; vertical-align: middle; word-wrap: break-word; }
  thead tr { background-color: #d6e4d6; }
  th { font-size: 12px; font-weight: 700; text-align: center; }
  tbody tr:nth-child(even) { background-color: #fcfcfc; }
  .signatures { display: flex; justify-content: space-between; margin-top: 45px; }
  .sig-box { text-align: center; width: 160px; border-top: 1px solid #000; padding-top: 5px; font-size: 13px; font-weight: 700; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  ${getPadCSS()}
</style>
</head>
<body>
${getPadHeaderHTML('সদস্য রেজিস্টার তালিকা', `শ্রেণী/ফিল্টার: ${filterText}`, 'রেজিস্টার/' + englishToBanglaNum(new Date().getFullYear().toString()), printDate)}
<table>
  <thead>
    <tr>
      <th style="width: 10%;">সদস্য নং</th>
      <th style="width: 28%; text-align: left;">সদস্যের নাম</th>
      <th style="width: 18%;">পদবী</th>
      <th style="width: 18%;">মোবাইল</th>
      <th style="width: 14%;">স্বাক্ষর</th>
      <th style="width: 12%;">মন্তব্য</th>
    </tr>
  </thead>
  <tbody>
    ${tableRows}
  </tbody>
</table>
<div class="signatures">
  <div class="sig-box">কোষাধ্যক্ষ</div>
  <div class="sig-box">সাধারণ সম্পাদক</div>
  <div class="sig-box">সভাপতি</div>
</div>
</body>
</html>`);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 800);
}

// ==========================================
// 2. Print Arrears Member List (A4 Layout)
// Column Layout: সদস্য নং | নাম | মোবাইল | মাসিক চাঁদা | বকেয়া চাঁদা | মন্তব্য
// ==========================================
function printArrearsList() {
    const searchVal = (document.getElementById('memberSearchInput')?.value || '').toLowerCase();
    
    const approvedActiveMembers = state.members.filter(m => {
        if (!m) return false;
        const st = (m.status || '').toLowerCase();
        return (st === 'active' || st === 'suspended' || st === '') && !m.delete_requested && !m.is_deleted;
    });

    // Only members with arrears (dueAmount > 0)
    const arrearsMembers = approvedActiveMembers.filter(m => {
        const memberDue = calculateMemberTotalDue(m.id);
        if (memberDue <= 0) return false;

        const realIndex = state.members.findIndex(member => member.id === m.id) + 1;
        const displayNum = String(realIndex).padStart(2, '0');
        const displayNumBN = englishToBanglaNum(displayNum);
        
        const matchesSearch = !searchVal || 
                              m.name.toLowerCase().includes(searchVal) || 
                              (m.phone && m.phone.includes(searchVal)) ||
                              displayNum.includes(searchVal) ||
                              displayNumBN.includes(searchVal) ||
                              m.id.includes(searchVal);
                              
        return matchesSearch;
    });

    if (arrearsMembers.length === 0) {
        alert("কোনো বকেয়া সদস্য পাওয়া যায়নি!");
        return;
    }

    // Sort numerically by real Index
    arrearsMembers.sort((a, b) => {
        const indexA = state.members.findIndex(m => m.id === a.id);
        const indexB = state.members.findIndex(m => m.id === b.id);
        return indexA - indexB;
    });

    let tableRows = '';
    let totalDuesSum = 0;

    arrearsMembers.forEach((m) => {
        const realIndex = state.members.findIndex(member => member.id === m.id) + 1;
        const displayNum = String(realIndex).padStart(2, '0');
        const dueAmount = calculateMemberTotalDue(m.id);
        const monthlyFee = m.member_type === 'Free' ? 0 : (parseFloat(m.monthly_fee) || 0);
        totalDuesSum += dueAmount;

        tableRows += `
            <tr>
                <td style="text-align: center; font-weight: bold;">${englishToBanglaNum(displayNum)}</td>
                <td style="text-align: left; font-weight: bold;">${m.name}</td>
                <td style="text-align: center;">${m.phone ? englishToBanglaNum(m.phone) : '—'}</td>
                <td style="text-align: right;">${monthlyFee > 0 ? '৳ ' + englishToBanglaNum(monthlyFee.toFixed(0)) : 'মওকুফ'}</td>
                <td style="text-align: right; font-weight: bold; color: #b71c1c;">৳ ${englishToBanglaNum(dueAmount.toFixed(0))}</td>
                <td style="text-align: center;"></td>
            </tr>
        `;
    });

    const printDate = new Date().toLocaleDateString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric' });
    const mosqueName = state.settings.mosque_name || state.settings.mosqueName || DEFAULT_SETTINGS.mosque_name || 'মসজিদের নাম';
    const mosqueAddress = state.settings.mosque_address || state.settings.address || DEFAULT_SETTINGS.mosque_address || '';
    const logoSrc = state.settings.logo_base64 || state.settings.logoData || '';

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) { alert("পপ-আপ ব্লক করা আছে। অনুগ্রহ করে ব্রাউজারে পপ-আপ অনুমতি দিন।"); return; }

    printWindow.document.write(`<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8">
<title>${mosqueName} — বকেয়া সদস্য তালিকা</title>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', 'SolaimanLipi', Arial, sans-serif; font-size: 13px; color: #000; background: #fff; }
  @page { size: A4 portrait; margin: 15mm 15mm 20mm 15mm; }
  .header { display: flex; align-items: flex-start; justify-content: center; position: relative; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 14px; min-height: 75px; }
  .logo { position: absolute; left: 0; top: 0; width: 68px; height: 68px; object-fit: contain; }
  .title-block { text-align: center; }
  .title-block h2 { font-size: 20px; font-weight: 700; margin-bottom: 3px; }
  .title-block p { font-size: 12px; color: #444; margin-bottom: 3px; }
  .title-block h3 { font-size: 15px; font-weight: 700; margin-top: 4px; border-bottom: 1px solid #555; display: inline-block; padding-bottom: 2px; color: #b71c1c; }
  .print-date { position: absolute; right: 0; top: 0; font-size: 11px; color: #555; text-align: right; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 20px; table-layout: fixed; }
  th, td { border: 1px solid #000; padding: 8px 6px; vertical-align: middle; word-wrap: break-word; }
  thead tr { background-color: #fbe9e7; }
  th { font-size: 12px; font-weight: 700; text-align: center; }
  tbody tr:nth-child(even) { background-color: #fff8f6; }
  tfoot tr { background-color: #f5d6d1; font-weight: 700; }
  .signatures { display: flex; justify-content: space-between; margin-top: 45px; }
  .sig-box { text-align: center; width: 160px; border-top: 1px solid #000; padding-top: 5px; font-size: 13px; font-weight: 700; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  ${getPadCSS()}
</style>
</head>
<body>
${getPadHeaderHTML('সদস্যদের বকেয়া চাঁদা পরিশোধের তালিকা', `মোট বকেয়া সদস্য সংখ্যা: ${englishToBanglaNum(arrearsMembers.length.toString())} জন`, 'বকেয়া-তালিকা/' + englishToBanglaNum(new Date().getFullYear().toString()), printDate)}
<table>
  <thead>
    <tr>
      <th style="width: 10%;">সদস্য নং</th>
      <th style="width: 28%; text-align: left;">সদস্যের নাম</th>
      <th style="width: 18%;">মোবাইল</th>
      <th style="width: 14%; text-align: right;">মাসিক চাঁদা</th>
      <th style="width: 16%; text-align: right;">মোট বকেয়া (৳)</th>
      <th style="width: 14%;">মন্তব্য</th>
    </tr>
  </thead>
  <tbody>
    ${tableRows}
    <tr style="font-weight: bold; background-color: #f5d6d1; border-top: 2px solid #000;">
      <td colspan="4" style="text-align: right; font-weight: bold; padding: 10px 8px;">সর্বমোট বকেয়া পরিমাণ:</td>
      <td style="text-align: right; color: #b71c1c; font-size: 14px; font-weight: 800; padding: 10px 8px;">৳ ${englishToBanglaNum(totalDuesSum.toFixed(0))}</td>
      <td></td>
    </tr>
  </tbody>
</table>
<div class="signatures">
  <div class="sig-box">কোষাধ্যক্ষ</div>
  <div class="sig-box">সাধারণ সম্পাদক</div>
  <div class="sig-box">সভাপতি</div>
</div>
</body>
</html>`);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 800);
}

// ==========================================
// Excel Export Function for Admin Settings
// ==========================================
function exportMembersToExcel() {
    // Filter active & approved members
    const approvedActiveMembers = state.members.filter(m => {
        if (!m) return false;
        const st = (m.status || '').toLowerCase();
        return (st === 'active' || st === 'suspended' || st === '') && !m.delete_requested && !m.is_deleted;
    });

    if (approvedActiveMembers.length === 0) {
        alert("এক্সপোর্ট করার মতো কোনো সক্রিয় সদস্য পাওয়া যায়নি!");
        return;
    }

    // Sort members numerically by realIndex/ID
    approvedActiveMembers.sort((a, b) => {
        const indexA = state.members.findIndex(m => m.id === a.id);
        const indexB = state.members.findIndex(m => m.id === b.id);
        return indexA - indexB;
    });

    const exportData = approvedActiveMembers.map(m => {
        const realIndex = state.members.findIndex(member => member.id === m.id) + 1;
        const displayNum = String(realIndex).padStart(2, '0');
        const dueAmount = calculateMemberTotalDue(m.id);

        return {
            'সদস্য নম্বর': `সদস্য নং- ${displayNum}`,
            'নাম': m.name || '',
            'মোবাইল': m.phone || '',
            'বকেয়া চাঁদা (৳)': dueAmount
        };
    });

    if (typeof XLSX === 'undefined') {
        alert("এক্সেল লাইব্রেরি লোড হয়নি, অনুগ্রহ করে পেজটি রিফ্রেশ করুন।");
        return;
    }

    const worksheet = XLSX.utils.json_to_sheet(exportData);

    // Set column widths for clean readability
    worksheet['!cols'] = [
        { wch: 18 }, // সদস্য নম্বর
        { wch: 28 }, // নাম
        { wch: 18 }, // মোবাইল
        { wch: 20 }  // বকেয়া চাঁদা (৳)
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'সদস্য তালিকা');

    const dateStr = new Date().toISOString().split('T')[0];
    XLSX.writeFile(workbook, `Member_List_${dateStr}.xlsx`);
}

// ==========================================
// Complete Database JSON Backup & Restore System
// ==========================================

function exportDatabaseToJSON() {
    try {
        if (!state.currentUser || state.currentUser.role !== 'admin') {
            alert("শুধুমাত্র এডমিন ডাটাবেস ব্যাকআপ ডাউনলোড করতে পারবেন!");
            return;
        }

        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        const hh = String(now.getHours()).padStart(2, '0');
        const min = String(now.getMinutes()).padStart(2, '0');

        const filename = `mosque_finance_backup_${yyyy}-${mm}-${dd}_${hh}-${min}.json`;

        const backupData = {
            version: '2.0.0',
            system: 'Mosque Finance Management System',
            exportDate: now.toISOString(),
            institution: state.settings?.mosque_name || 'পূর্ব মোহাজের পাড়া জামে মসজিদ',
            settings: state.settings || {},
            members: state.members || [],
            transactions: state.transactions || [],
            subscriptions: state.subscriptions || [],
            committee: state.committee || [],
            users: state.users || {},
            global_recycle_bin: state.global_recycle_bin || []
        };

        const jsonStr = JSON.stringify(backupData, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        const membersCount = englishToBanglaNum((state.members || []).length.toString());
        const txCount = englishToBanglaNum((state.transactions || []).length.toString());
        const subCount = englishToBanglaNum((state.subscriptions || []).length.toString());

        alert(`সফলভাবে সম্পূর্ণ ডাটাবেস ব্যাকআপ ফাইল (.json) ডাউনলোড হয়েছে!\n\n` +
              `ফাইলের নাম: ${filename}\n` +
              `• মোট সদস্য: ${membersCount} জন\n` +
              `• মোট লেনদেন: ${txCount} টি\n` +
              `• মোট চাঁদা রেকর্ড: ${subCount} টি`);
    } catch (err) {
        console.error("JSON Export Error:", err);
        alert("ডাটাবেস ব্যাকআপ তৈরি করতে সমস্যা হয়েছে: " + err.message);
    }
}
window.exportDatabaseToJSON = exportDatabaseToJSON;

function restoreDatabaseFromJSON(event) {
    const fileInput = event.target;
    if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
        return;
    }

    if (!state.currentUser || state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন ডাটাবেস রিস্টোর করতে পারবেন!");
        fileInput.value = '';
        return;
    }

    const file = fileInput.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const content = e.target.result;
            let parsed;
            try {
                parsed = JSON.parse(content);
            } catch (jsonErr) {
                throw new Error("ফাইলটি সঠিক JSON ফরম্যাটে নেই অথবা ক্ষতিগ্রস্ত হয়েছে।");
            }

            // Support unwrapping from Firebase RTDB export or direct backup format
            let backup = parsed;
            if (backup.mosque_app_data && backup.mosque_app_data.main_state) {
                backup = backup.mosque_app_data.main_state;
            } else if (backup.main_state) {
                backup = backup.main_state;
            }

            if (!backup || typeof backup !== 'object') {
                throw new Error("ফাইলটিতে সঠিক ডাটাবেস কাঠামো পাওয়া যায়নি।");
            }

            const members = Array.isArray(backup.members) ? backup.members : [];
            const transactions = Array.isArray(backup.transactions) ? backup.transactions : [];
            const subscriptions = Array.isArray(backup.subscriptions) ? backup.subscriptions : [];
            const committee = Array.isArray(backup.committee) ? backup.committee : [];

            if (members.length === 0 && transactions.length === 0 && !backup.settings) {
                throw new Error("ফাইলটিতে কোনো সদস্য, লেনদেন বা সেটিংস ডাটা পাওয়া যায়নি।");
            }

            const confirmMsg = `আপনি কি নিশ্চিতভাবে এই ব্যাকআপ ফাইলটি রিস্টোর করতে চান?\n\n` +
                               `ব্যাকআপ ফাইলের বিবরণ:\n` +
                               `• সদস্য সংখ্যা: ${englishToBanglaNum(members.length.toString())} জন\n` +
                               `• লেনদেন সংখ্যা: ${englishToBanglaNum(transactions.length.toString())} টি\n` +
                               `• চাঁদা রেকর্ড: ${englishToBanglaNum(subscriptions.length.toString())} টি\n` +
                               `• পরিচালনা কমিটি: ${englishToBanglaNum(committee.length.toString())} জন\n\n` +
                               `[নিরাপত্তা সতর্কতা]: রিস্টোর সম্পন্ন হলে বর্তমান ডাটাবেস প্রতিস্থাপিত হবে। তবে আপনার বর্তমান সকল তথ্যের একটি ব্যাকআপ স্বয়ংক্রিয়ভাবে ৩০ দিনের জন্য 'ডাটাবেস রিসাইকেল বিন'-এ সংরক্ষিত থাকবে।`;

            if (!confirm(confirmMsg)) {
                fileInput.value = '';
                return;
            }

            // 1. Mandatory snapshot into 30-day recycle bin before overwrite
            backupToRecycleBin();

            // 2. Safely replace state
            state.members = JSON.parse(JSON.stringify(members));
            state.transactions = JSON.parse(JSON.stringify(transactions));
            state.subscriptions = JSON.parse(JSON.stringify(subscriptions));
            if (committee.length > 0) {
                state.committee = JSON.parse(JSON.stringify(committee));
            }
            if (backup.settings && typeof backup.settings === 'object') {
                state.settings = { ...DEFAULT_SETTINGS, ...backup.settings };
            }
            if (backup.users && typeof backup.users === 'object' && Object.keys(backup.users).length > 0) {
                state.users = { ...DEFAULT_USERS, ...backup.users };
            }

            // 3. Preserve recent snapshots and merge any snapshots in imported backup
            if (Array.isArray(backup.global_recycle_bin)) {
                backup.global_recycle_bin.forEach(snap => {
                    if (snap && snap.deletedAt && !state.global_recycle_bin.some(s => s.deletedAt === snap.deletedAt)) {
                        state.global_recycle_bin.push(snap);
                    }
                });
            }

            // 4. Save to LocalStorage and push to Firebase RTDB
            saveState();

            // 5. Update UI
            applySettingsToUI();
            calculateFundBalances();
            refreshAppUI();
            if (typeof renderGlobalRecycleBin === 'function') renderGlobalRecycleBin();
            if (typeof renderRecycleBin === 'function') renderRecycleBin();

            alert("ডাটাবেস সফলভাবে রিস্টোর করা হয়েছে এবং ফায়ারবেস ক্লাউডে সিঙ্ক করা হয়েছে!\n\nপূর্ববর্তী ডাটাবেসের একটি কপি ৩০ দিনের জন্য 'ডাটাবেস রিসাইকেল বিন'-এ সুরক্ষিত আছে।");
        } catch (err) {
            console.error("JSON Restore Error:", err);
            alert("ডাটাবেস রিস্টোর করতে ব্যর্থ হয়েছে!\nকারণ: " + err.message);
        } finally {
            fileInput.value = '';
        }
    };

    reader.onerror = function() {
        alert("ফাইলটি পড়তে ত্রুটি হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।");
        fileInput.value = '';
    };

    reader.readAsText(file);
}
window.restoreDatabaseFromJSON = restoreDatabaseFromJSON;



// ==========================================
// Print Monthly Member-wise Collection Report & Summary (A4 Layout)
// Allows Cashier and Admin to see and print who paid how much this month

// ==========================================
// Print Monthly Member-wise Receipt Collection Report & Summary (A4 Layout)
// Lists ONLY members who paid, organized strictly by Receipt Number & Amount

// ==========================================
// Print Monthly Member-wise Receipt Collection Report & Summary (A4 Layout)
// STRICT CASH-ACCOUNTING: Lists ONLY receipts physically collected/posted in THIS month
// Previous/Future months' advances are NOT included in this month's cash receipts.

// ==========================================
// Print Monthly Member-wise Receipt Collection Report & Summary (A4 Layout)
// PROFESSIONAL STRICT CASH ACCRUAL:
// Source of truth is state.transactions (Every real receipt posted = 1 row)
// No duplicate advance rows, no phantom receipts.
// ==========================================
function generateMonthlyMemberCollectionReport(customMonth, customYear, customMode) {
    try {
        const monthSelect = document.getElementById('reportMonth');
        const yearSelect = document.getElementById('reportYear');
        
        let selectedMonth = customMonth ? parseInt(customMonth) : (monthSelect ? parseInt(monthSelect.value) : (new Date().getMonth() + 1));
        let selectedYear = customYear ? parseInt(customYear) : (yearSelect ? parseInt(yearSelect.value) : new Date().getFullYear());
        
        if (isNaN(selectedMonth) || selectedMonth < 1 || selectedMonth > 12) selectedMonth = new Date().getMonth() + 1;
        if (isNaN(selectedYear) || selectedYear < 2000) selectedYear = new Date().getFullYear();

        const monthName = BANGLA_MONTHS[selectedMonth] || 'বর্তমান মাস';
        const yearBN = englishToBanglaNum(selectedYear.toString());
        const monthNumBN = englishToBanglaNum(String(selectedMonth).padStart(2, '0'));
        const monthPrefix = selectedYear + '-' + String(selectedMonth).padStart(2, '0');
        const printDate = new Date().toLocaleDateString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric' });

        const mosqueName = state.settings.mosque_name || state.settings.mosqueName || (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS.mosque_name : 'পূর্ব মোহাজের পাড়া জামে মসজিদ');

        // 1. Gather ONLY actual posted transactions in this selected month
        const receiptList = [];

        const seenReceiptKeys = new Set();

        (state.transactions || []).forEach(tx => {
            if (tx.transaction_type !== 'INCOME') return;
            const txDate = tx.date || '';
            
            // STRICT FILTER: Transaction date must strictly belong to this selected month!
            if (!txDate.startsWith(monthPrefix)) return;

            const isMemberFee = (tx.member_id && state.members.some(m => m.id === tx.member_id)) ||
                                tx.category === 'Subscription' ||
                                tx.category === 'সদস্য চাঁদা' ||
                                tx.category === 'মাসিক চাঁদা' ||
                                tx.is_member_fee;

            const txMode = (tx.payment_mode === 'BANK' || tx.payment_method === 'BANK') ? 'BANK' : 'CASH';
            if (customMode && customMode !== 'ALL' && customMode !== txMode) return;

            if (isMemberFee && parseFloat(tx.amount || 0) > 0) {
                const member = (state.members || []).find(m => m.id === tx.member_id);
                
                // Never include phantom/internal deduction markers as receipt number
                let cleanReceiptNo = tx.receipt_no ? String(tx.receipt_no).trim() : '';
                if (cleanReceiptNo.toUpperCase() === 'ADVANCE' || cleanReceiptNo === '—') {
                    cleanReceiptNo = '';
                }

                // DEDUPLICATION: Prevent any duplicate entry from showing twice
                const dedupeKey = cleanReceiptNo ? 
                    ('M_' + (tx.member_id || '') + '_R_' + cleanReceiptNo + '_D_' + txDate + '_A_' + parseFloat(tx.amount || 0).toFixed(2)) : 
                    ('TX_' + tx.id);

                if (seenReceiptKeys.has(dedupeKey)) {
                    return; // Skip duplicate!
                }
                seenReceiptKeys.add(dedupeKey);

                receiptList.push({
                    id: tx.id,
                    receipt_no: cleanReceiptNo || '—',
                    member_id: tx.member_id || '',
                    member_name: member ? member.name : (tx.description ? tx.description.split('-')[0].trim() : 'সদস্য চাঁদা'),
                    phone: member ? (member.phone || '') : '',
                    amount: parseFloat(tx.amount || 0),
                    date: tx.date || '',
                    payment_mode: (tx.payment_mode === 'BANK' || tx.payment_method === 'BANK') ? 'ব্যাংক' : 'নগদ',
                    description: tx.description || ('মাসিক চাঁদা আদায় (' + monthName + ' ' + yearBN + ')'),
                    collector: tx.created_by || tx.collected_by || 'কোষাধ্যক্ষ'
                });
            }
        });

        if (receiptList.length === 0) {
            alert(monthName + ' ' + yearBN + ' খ্রি: মাসে চাঁদা আদায়ের কোনো রশিদ পোস্টিং এন্ট্রি পাওয়া যায়নি!');
            return;
        }

        // 2. Sort: 1st Priority = Date (Ascending), 2nd Priority = Receipt Number (Numeric Ascending)
        receiptList.sort((a, b) => {
            const dateA = new Date(a.date || '1970-01-01').getTime();
            const dateB = new Date(b.date || '1970-01-01').getTime();
            
            // 1st Priority: Date
            if (dateA !== dateB) {
                return dateA - dateB;
            }

            // 2nd Priority: Receipt Number (numeric)
            const numA = parseInt(a.receipt_no);
            const numB = parseInt(b.receipt_no);
            
            if (!isNaN(numA) && !isNaN(numB)) {
                return numA - numB;
            }
            if (a.receipt_no !== '—' && b.receipt_no === '—') return -1;
            if (a.receipt_no === '—' && b.receipt_no !== '—') return 1;
            
            return String(a.receipt_no || '').localeCompare(String(b.receipt_no || ''));
        });

        // 3. Calculate Aggregated Summaries
        let totalCollectedAmount = 0;
        const uniquePayingMembers = new Set();

        receiptList.forEach(item => {
            totalCollectedAmount += item.amount;
            if (item.member_id) uniquePayingMembers.add(item.member_id);
            else if (item.member_name) uniquePayingMembers.add(item.member_name);
        });

        const totalReceiptsCount = receiptList.length;
        const totalPayersCount = uniquePayingMembers.size;
        const avgPerReceipt = totalReceiptsCount > 0 ? (totalCollectedAmount / totalReceiptsCount) : 0;
        const paidWords = totalCollectedAmount > 0 ? numberToBanglaWords(totalCollectedAmount) : 'শূন্য টাকা মাত্র';

        // 4. Generate Table Rows (6 columns: ক্র:নং, সদস্য নাম, তারিখ, রশিদ নং, চাঁদা, বকেয়া)
        let tableRowsHtml = '';
        receiptList.forEach((item, index) => {
            const slBN = englishToBanglaNum((index + 1).toString());
            const receiptNoBN = (item.receipt_no && item.receipt_no !== '—') ? englishToBanglaNum(item.receipt_no) : '—';
            const dateBN = item.date ? formatDate(item.date) : '—';
            const amountBN = englishToBanglaNum(item.amount.toFixed(2));
            
            // Calculate current total due for this member
            const memberDue = item.member_id ? calculateMemberTotalDue(item.member_id) : 0;
            const dueDisplay = memberDue > 0 ? 
                ('<span style="color: #b71c1c; font-weight: 700;">৳ ' + englishToBanglaNum(memberDue.toFixed(2)) + '</span>') : 
                ('<span style="color: #1b5e20; font-weight: 700;">পরিশোধিত</span>');

            tableRowsHtml += '<tr>' +
                '<td style="text-align:center; font-weight:600;">' + slBN + '</td>' +
                '<td style="text-align:left; font-weight:700; padding-left:8px;">' + item.member_name + '</td>' +
                '<td style="text-align:center; font-size:11px;">' + dateBN + '</td>' +
                '<td style="text-align:center; font-weight:800; color:#0d47a1; font-size:12px; background:#f0f7ff;">' + receiptNoBN + '</td>' +
                '<td style="text-align:right; font-weight:800; color:#1b5e20; font-size:12px; background:#f4faf6; padding-right:8px;">৳ ' + amountBN + '</td>' +
                '<td style="text-align:right; font-size:11px; padding-right:8px;">' + dueDisplay + '</td>' +
            '</tr>';
        });

        // 5. Total Row at Bottom (aligned with 6 columns)
        const totalRowHtml = '<tr style="background-color: #e8f5e9; font-weight: 800; border-top: 2.5px solid #000;">' +
            '<td colspan="4" style="text-align: right; padding-right: 14px; font-size: 12px; font-weight: 800;">' +
                'সর্বমোট আদায় (' + englishToBanglaNum(totalReceiptsCount.toString()) + ' টি রশিদে মোট ' + englishToBanglaNum(totalPayersCount.toString()) + ' জন সদস্য):' +
            '</td>' +
            '<td style="text-align: right; color: #1b5e20; font-weight: 800; font-size: 13px; padding-right: 8px; background: #dcedc8;">' +
                '৳ ' + englishToBanglaNum(totalCollectedAmount.toFixed(2)) +
            '</td>' +
            '<td style="background: #e8f5e9;"></td>' +
        '</tr>';

        // 6. Full Printable HTML Document
        const htmlDocument = '<!DOCTYPE html>' +
        '<html lang="bn"><head><meta charset="UTF-8">' +
        '<title>' + mosqueName + ' — রশিদ নম্বর ভিত্তিক চাঁদা আদায় তালিকা (' + monthName + ' ' + yearBN + ')</title>' +
        '<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">' +
        '<style>' +
        '* { margin: 0; padding: 0; box-sizing: border-box; }' +
        'body { font-family: "Hind Siliguri", "Noto Sans Bengali", "SolaimanLipi", Arial, sans-serif; font-size: 11px; color: #000; background: #fff; padding: 8mm; }' +
        '@page { size: A4 portrait; margin: 8mm 8mm 12mm 8mm; }' +
        'table { width: 100%; border-collapse: collapse; margin-top: 8px; margin-bottom: 14px; table-layout: fixed; }' +
        'th, td { border: 1px solid #333; padding: 5px 3px; vertical-align: middle; word-wrap: break-word; }' +
        'thead tr { background-color: #d6e4d6; }' +
        'th { font-size: 11px; font-weight: 700; text-align: center; }' +
        'tbody tr:nth-child(even) { background-color: #fafafa; }' +
        '.report-footer { margin-top: 12px; font-size: 11.5px; line-height: 1.8; border-top: 1px dashed #777; padding-top: 8px; }' +
        '.signatures { display: flex; justify-content: space-between; margin-top: 38px; }' +
        '.sig-box { text-align: center; width: 150px; border-top: 1px solid #000; padding-top: 5px; font-size: 11.5px; font-weight: 700; }' +
        '@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }' +
        getPadCSS() +
        '</style></head><body>' +
        getPadHeaderHTML('রশিদ নম্বর ভিত্তিক চাঁদা আদায় বিবরণী', 'মাস: ' + monthName + ' ' + yearBN + ' খ্রি: (চলতি মাসের পোস্টিং)', 'রশিদ-আদায়/' + yearBN + '/' + monthNumBN, printDate) +
        '<table><thead><tr>' +
        '<th style="width: 8%;">ক্র:নং</th>' +
        '<th style="width: 28%; text-align: left; padding-left: 8px;">সদস্য নাম</th>' +
        '<th style="width: 16%;">তারিখ</th>' +
        '<th style="width: 14%;">রশিদ নং</th>' +
        '<th style="width: 17%; text-align: right; padding-right: 8px;">চাঁদা</th>' +
        '<th style="width: 17%; text-align: right; padding-right: 8px;">বকেয়া</th>' +
        '</tr></thead><tbody>' +
        tableRowsHtml +
        totalRowHtml +
        '</tbody></table>' +
        '<div class="report-footer">' +
        '<strong>রশিদ আদায় সারাংশ:</strong> ' + monthName + ' ' + yearBN + ' মাসে মোট <strong>' + englishToBanglaNum(totalReceiptsCount.toString()) + '</strong> টি রশিদের মাধ্যমে মোট <strong>' + englishToBanglaNum(totalPayersCount.toString()) + '</strong> জন সদস্য থেকে সর্বমোট <strong>৳ ' + englishToBanglaNum(totalCollectedAmount.toFixed(2)) + '</strong> টাকা আদায় করা হয়েছে।<br>' +
        '<strong>কথায়:</strong> ' + paidWords + '।' +
        '</div>' +
        '<div class="signatures">' +
        '<div class="sig-box">কোষাধ্যক্ষ</div>' +
        '<div class="sig-box">সাধারণ সম্পাদক</div>' +
        '<div class="sig-box">সভাপতি</div>' +
        '</div>' +
        '</body></html>';

        const printWindow = window.open('', '_blank', 'width=950,height=750');
        if (!printWindow) {
            alert("পপ-আপ ব্লক করা আছে। অনুগ্রহ করে ব্রাউজারে এই সাইটের জন্য পপ-আপ অনুমতি দিন এবং আবার চেষ্টা করুন।");
            return;
        }

        printWindow.document.write(htmlDocument);
        printWindow.document.close();
        printWindow.focus();
        setTimeout(function() { printWindow.print(); }, 800);

    } catch (err) {
        console.error("Error in generateMonthlyMemberCollectionReport: ", err);
        alert("রশিদ ভিত্তিক চাঁদা আদায় তালিকা তৈরি করার সময় একটি ত্রুটি হয়েছে:\n" + err.message);
    }
}


// ==========================================
// Monthly Collection Filter Modal Handlers
// ==========================================
function openMonthlyCollectionFilterModal() {
    const now = new Date();
    const curMonth = document.getElementById('reportMonth') ? parseInt(document.getElementById('reportMonth').value) : (now.getMonth() + 1);
    const curYear = document.getElementById('reportYear') ? parseInt(document.getElementById('reportYear').value) : now.getFullYear();

    const mSelect = document.getElementById('filterReportMonth');
    const ySelect = document.getElementById('filterReportYear');
    const modeSelect = document.getElementById('filterReportMode');
    
    if (mSelect) mSelect.value = curMonth.toString();
    if (ySelect) ySelect.value = curYear.toString();
    if (modeSelect) modeSelect.value = 'ALL';

    updateMonthlyFilterPreview();
    openModal('monthly-collection-filter-modal');
}

function updateMonthlyFilterPreview() {
    const m = parseInt(document.getElementById('filterReportMonth')?.value) || (new Date().getMonth() + 1);
    const y = parseInt(document.getElementById('filterReportYear')?.value) || new Date().getFullYear();
    const mode = document.getElementById('filterReportMode')?.value || 'ALL';
    const monthPrefix = y + '-' + String(m).padStart(2, '0');

    let count = 0;
    let total = 0;

    (state.transactions || []).forEach(tx => {
        if (tx.transaction_type !== 'INCOME') return;
        if (!tx.date || !tx.date.startsWith(monthPrefix)) return;

        const isMemberFee = (tx.member_id && state.members.some(mem => mem.id === tx.member_id)) ||
                            tx.category === 'Subscription' ||
                            tx.category === 'সদস্য চাঁদা' ||
                            tx.category === 'মাসিক চাঁদা' ||
                            tx.is_member_fee;

        if (isMemberFee && parseFloat(tx.amount || 0) > 0) {
            const pm = (tx.payment_mode === 'BANK' || tx.payment_method === 'BANK') ? 'BANK' : 'CASH';
            if (mode === 'ALL' || mode === pm) {
                count++;
                total += parseFloat(tx.amount || 0);
            }
        }
    });

    const previewEl = document.getElementById('monthlyFilterPreviewStats');
    if (previewEl) {
        if (count > 0) {
            previewEl.innerHTML = '<div style="display: flex; justify-content: space-between; align-items: center;">' +
                '<span style="color: #1565c0; font-weight: 700;"><i class="fa-solid fa-receipt"></i> প্রাপ্ত রশিদ: ' + englishToBanglaNum(count.toString()) + ' টি</span>' +
                '<span style="color: #1b5e20; font-weight: 800; font-size: 14px;"><i class="fa-solid fa-money-bill-wave"></i> মোট আদায়: ৳ ' + englishToBanglaNum(total.toFixed(2)) + '</span>' +
            '</div>';
        } else {
            previewEl.innerHTML = '<span style="color: #c62828;"><i class="fa-solid fa-circle-exclamation"></i> এই মাসে কোনো চাঁদা আদায়ের রশিদ পাওয়া যায়নি।</span>';
        }
    }
}

function submitMonthlyCollectionReportFromModal() {
    const m = parseInt(document.getElementById('filterReportMonth')?.value) || (new Date().getMonth() + 1);
    const y = parseInt(document.getElementById('filterReportYear')?.value) || new Date().getFullYear();
    const mode = document.getElementById('filterReportMode')?.value || 'ALL';
    
    closeModal('monthly-collection-filter-modal');
    generateMonthlyMemberCollectionReport(m, y, mode);
}

// ==========================================
// SMS Gateway Integration (Bulk SMS Dhaka) & Member Due Dispatcher
// ==========================================

// Helper: Normalize BD Phone Number to standard 11-digit string (e.g. 01XXXXXXXXX)
function cleanBDPhoneNumber(rawPhone) {
    if (!rawPhone) return '';
    let cleaned = rawPhone.toString().replace(/[^0-9]/g, '');
    if (cleaned.startsWith('880')) {
        cleaned = cleaned.substring(2);
    }
    if (cleaned.length === 11 && cleaned.startsWith('01')) {
        return cleaned;
    }
    return cleaned;
}
window.cleanBDPhoneNumber = cleanBDPhoneNumber;

// Helper: Calculate characters and SMS message parts (Bangla Unicode: 70/67 chars, English GSM: 160/153 chars)
function calculateSmsParts(text) {
    if (!text) return { length: 0, parts: 0, isUnicode: false };
    // Check if contains non-ASCII characters (like Bengali)
    const isUnicode = /[^\u0000-\u007F]/.test(text);
    const len = text.length;
    let parts = 1;
    if (isUnicode) {
        if (len <= 70) parts = 1;
        else parts = Math.ceil(len / 67);
    } else {
        if (len <= 160) parts = 1;
        else parts = Math.ceil(len / 153);
    }
    return { length: len, parts, isUnicode };
}
window.calculateSmsParts = calculateSmsParts;

function updateSmsCharCounter(text) {
    const el = document.getElementById('smsTemplateCharCount');
    if (!el) return;
    const info = calculateSmsParts(text);
    el.innerText = `${englishToBanglaNum(info.length.toString())} অক্ষর (${englishToBanglaNum(info.parts.toString())} SMS)`;
}
window.updateSmsCharCounter = updateSmsCharCounter;

function updateSingleSmsCharCounter(text) {
    const el = document.getElementById('singleSmsCharCount');
    if (!el) return;
    const info = calculateSmsParts(text);
    el.innerText = `${englishToBanglaNum(info.length.toString())} অক্ষর (${englishToBanglaNum(info.parts.toString())} SMS)`;
}
window.updateSingleSmsCharCounter = updateSingleSmsCharCounter;

function toggleSmsApiKeyVisibility() {
    const input = document.getElementById('smsApiKey');
    const icon = document.getElementById('toggleApiKeyVisibility');
    if (!input) return;
    if (input.type === 'password') {
        input.type = 'text';
        if (icon) icon.className = 'fa-solid fa-eye-slash';
    } else {
        input.type = 'password';
        if (icon) icon.className = 'fa-solid fa-eye';
    }
}
window.toggleSmsApiKeyVisibility = toggleSmsApiKeyVisibility;

function insertSmsTag(tag) {
    const textarea = document.getElementById('smsDueTemplate');
    if (!textarea) return;
    const start = textarea.selectionStart || 0;
    const end = textarea.selectionEnd || 0;
    const val = textarea.value;
    textarea.value = val.substring(0, start) + tag + val.substring(end);
    textarea.focus();
    textarea.selectionStart = textarea.selectionEnd = start + tag.length;
    updateSmsCharCounter(textarea.value);
}
window.insertSmsTag = insertSmsTag;

function updatePaymentSmsCharCounter(text) {
    const el = document.getElementById('smsPaymentTemplateCharCount');
    if (!el) return;
    const info = calculateSmsParts(text);
    el.innerText = `${englishToBanglaNum(info.length.toString())} অক্ষর (${englishToBanglaNum(info.parts.toString())} SMS)`;
}
window.updatePaymentSmsCharCounter = updatePaymentSmsCharCounter;

function insertPaymentSmsTag(tag) {
    const textarea = document.getElementById('smsPaymentTemplate');
    if (!textarea) return;
    const start = textarea.selectionStart || 0;
    const end = textarea.selectionEnd || 0;
    const val = textarea.value;
    textarea.value = val.substring(0, start) + tag + val.substring(end);
    textarea.focus();
    textarea.selectionStart = textarea.selectionEnd = start + tag.length;
    updatePaymentSmsCharCounter(textarea.value);
}
window.insertPaymentSmsTag = insertPaymentSmsTag;

// Core SMS Dispatch Engine (Serverless API with direct fallback)
async function sendBulkSmsDhakaApi({ apikey, callerID, number, message }) {
    const cleanNumber = cleanBDPhoneNumber(number);
    if (!cleanNumber || cleanNumber.length !== 11) {
        throw new Error(`ভুল বা অসম্পূর্ণ মোবাইল নম্বর (${number})`);
    }
    if (!apikey) {
        throw new Error("এসএমএস গেটওয়ের API Key সেট করা নেই। এডমিন সেটিংস থেকে সেট করুন।");
    }
    if (!message || !message.trim()) {
        throw new Error("এসএমএস বার্তা খালি থাকতে পারে না।");
    }

    const payload = {
        apikey: apikey.trim(),
        callerID: (callerID || '1234').trim(),
        number: cleanNumber,
        message: message.trim()
    };

    // 1. Try Serverless Proxy API (/api/send-sms) first to avoid CORS & AdBlock issues
    try {
        const proxyRes = await fetch('/api/send-sms', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (proxyRes.status !== 404) {
            const data = await proxyRes.json();
            if (proxyRes.ok && data.success) {
                return { success: true, message: data.message || 'এসএমএস সফলভাবে পৌঁছেছে', raw: data };
            } else {
                return { success: false, message: data.message || `ব্যর্থ হয়েছে (কোড: ${proxyRes.status})`, raw: data };
            }
        }
    } catch (proxyErr) {
        console.warn("Proxy API /api/send-sms unavailable, falling back to direct call:", proxyErr);
    }

    // 2. Fallback: Direct call to bulksmsdhaka.net
    const encodedMsg = encodeURIComponent(payload.message);
    const encodedKey = encodeURIComponent(payload.apikey);
    const encodedCaller = encodeURIComponent(payload.callerID);
    const url = `https://bulksmsdhaka.net/api/sendtext?apikey=${encodedKey}&callerID=${encodedCaller}&number=${cleanNumber}&message=${encodedMsg}`;

    try {
        const response = await fetch(url, {
            method: 'GET',
            mode: 'cors'
        });

        const text = await response.text();
        let json = null;
        try {
            json = JSON.parse(text);
        } catch (parseErr) {
            json = { raw: text };
        }

        // Extract raw message from any casing or structure
        const rawMsg = (json && (json.message || json.Message || json.error || json.msg)) || (typeof text === 'string' && text.length < 250 ? text : '');

        // Check for specific IP Whitelist error from BulkSMSDhaka
        if (rawMsg && (rawMsg.includes('not whitelisted') || rawMsg.includes('Access Denied') || rawMsg.includes('IP'))) {
            return {
                success: false,
                message: `BulkSMSDhaka থেকে অ্যাক্সেস বাতিল (IP Whitelist সমস্যা):\n\n"${rawMsg}"\n\n👉 সমাধান:\n১. bulksmsdhaka.net-এ লগইন করুন।\n২. Developer / API Settings-এ গিয়ে আপনার IP Whitelist-এ আইপি যুক্ত করুন অথবা IP Whitelist নিষ্ক্রিয় (Disable) করুন।\n৩. অথবা BulkSMSDhaka হেল্পলাইনে (01682314951) কল/মেসেজ দিয়ে IP Restriction বন্ধ করতে বলুন।`,
                raw: json
            };
        }

        if (json && json.error) {
            return { success: false, message: json.error, raw: json };
        }
        if (json && (json.Success === "true" || json.Status === "1000" || json.status === "success")) {
            return { success: true, message: rawMsg || 'এসএমএস সফলভাবে পৌঁছেছে', raw: json };
        }
        if (json && (json.Success === "false" || json.status === 'error')) {
            return { success: false, message: rawMsg || 'এসএমএস রিকোয়েস্ট ব্যর্থ হয়েছে', raw: json };
        }

        // If status is ok and not explicit error
        if (response.ok) {
            return { success: true, message: rawMsg || 'এসএমএস রিকোয়েস্ট গৃহীত হয়েছে', raw: json };
        }
        return { success: false, message: rawMsg || `সার্ভার রেসপন্স কোড: ${response.status}`, raw: json };
    } catch (netErr) {
        console.error("SMS Gateway Fetch Error:", netErr);
        throw new Error("এসএমএস সার্ভারের সাথে সংযোগ করা যায়নি (" + netErr.message + ")");
    }
}
window.sendBulkSmsDhakaApi = sendBulkSmsDhakaApi;

// Client Public IP Detection for Easy Whitelisting
async function detectAndShowUserIp() {
    const ipEl = document.getElementById('detectedUserIpText');
    if (!ipEl) return;
    try {
        const res = await fetch('https://api.ipify.org?format=json');
        const data = await res.json();
        if (data && data.ip) {
            ipEl.textContent = data.ip;
            ipEl.dataset.ip = data.ip;
        } else {
            ipEl.textContent = 'পাওয়া যায়নি';
        }
    } catch (e) {
        if (ipEl) ipEl.textContent = 'পাওয়া যায়নি';
    }
}

function copyDetectedIp() {
    const ipEl = document.getElementById('detectedUserIpText');
    const ip = ipEl?.dataset?.ip || ipEl?.textContent;
    if (ip && ip !== 'লোড হচ্ছে...' && ip !== 'পাওয়া যায়নি') {
        navigator.clipboard.writeText(ip).then(() => {
            alert(`আপনার আইপি (${ip}) ক্লিপবোর্ডে কপি করা হয়েছে!\nএটি bulksmsdhaka.net-এর API IP Whitelist-এ যুক্ত করুন।`);
        }).catch(() => {
            alert(`আপনার আইপি: ${ip}`);
        });
    } else {
        alert("আইপি লোড হয়নি, অনুগ্রহ করে পেজ রিফ্রেশ করুন।");
    }
}
window.copyDetectedIp = copyDetectedIp;

// Populate SMS Gateway Inputs in Settings
function populateSmsGatewayInputs() {
    const gw = state.settings.sms_gateway || DEFAULT_SETTINGS.sms_gateway || {};
    const keyInput = document.getElementById('smsApiKey');
    const callerInput = document.getElementById('smsCallerId');
    const tplInput = document.getElementById('smsDueTemplate');
    const badge = document.getElementById('smsGatewayStatusBadge');

    if (keyInput) keyInput.value = gw.api_key || '';
    if (callerInput) callerInput.value = gw.caller_id || '1234';
    if (tplInput) {
        tplInput.value = gw.due_template || DEFAULT_SETTINGS.sms_gateway.due_template;
        updateSmsCharCounter(tplInput.value);
    }
    const payTplInput = document.getElementById('smsPaymentTemplate');
    if (payTplInput) {
        payTplInput.value = gw.payment_template || (DEFAULT_SETTINGS.sms_gateway && DEFAULT_SETTINGS.sms_gateway.payment_template) || 'সম্মানিত {name}, {mosque_name}-এ আপনার চাঁদা ৳{amount} (রশিদ নং: {receipt_no}) সফলভাবে জমা হয়েছে। ধন্যবাদ।';
        updatePaymentSmsCharCounter(payTplInput.value);
    }

    if (badge) {
        if (gw.api_key && gw.api_key.trim()) {
            badge.innerHTML = '<i class="fa-solid fa-circle-check"></i> সংযুক্ত';
            badge.style.background = '#e8f5e9';
            badge.style.color = '#2e7d32';
            badge.style.borderColor = '#a5d6a7';
        } else {
            badge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> সেটআপ প্রয়োজন';
            badge.style.background = '#fff8e1';
            badge.style.color = '#f57f17';
            badge.style.borderColor = '#ffe082';
        }
    }

    // Auto-detect current internet IP
    detectAndShowUserIp();
}
window.populateSmsGatewayInputs = populateSmsGatewayInputs;

// Save SMS Gateway Settings Form
function handleSaveSmsGatewaySettings(e) {
    if (e) e.preventDefault();
    if (!state.currentUser || state.currentUser.role !== 'admin') {
        alert("শুধুমাত্র এডমিন এসএমএস গেটওয়ে কনফিগারেশন পরিবর্তন করতে পারবেন!");
        return;
    }

    const key = document.getElementById('smsApiKey')?.value.trim() || '';
    const caller = document.getElementById('smsCallerId')?.value.trim() || '1234';
    const tpl = document.getElementById('smsDueTemplate')?.value.trim() || DEFAULT_SETTINGS.sms_gateway.due_template;
    const payTpl = document.getElementById('smsPaymentTemplate')?.value.trim() || (DEFAULT_SETTINGS.sms_gateway && DEFAULT_SETTINGS.sms_gateway.payment_template);

    if (!key) {
        alert("অনুগ্রহ করে আপনার bulksmsdhaka.net এর API Key প্রদান করুন!");
        return;
    }

    state.settings.sms_gateway = {
        api_key: key,
        caller_id: caller,
        due_template: tpl,
        payment_template: payTpl
    };

    saveState();
    populateSmsGatewayInputs();
    alert("এসএমএস গেটওয়ে সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে!");
}
window.handleSaveSmsGatewaySettings = handleSaveSmsGatewaySettings;

// Send Quick Test SMS from Settings
async function sendTestSms() {
    const gw = state.settings.sms_gateway || {};
    const key = gw.api_key || document.getElementById('smsApiKey')?.value.trim();
    const caller = gw.caller_id || document.getElementById('smsCallerId')?.value.trim() || '1234';
    const phone = document.getElementById('smsTestNumber')?.value.trim();

    if (!key) {
        alert("টেস্ট এসএমএস পাঠানোর আগে API Key সেভ করুন বা ঘরে লিখুন!");
        return;
    }
    if (!phone) {
        alert("অনুগ্রহ করে টেস্ট মোবাইল নম্বরটি লিখুন (যেমন: 01XXXXXXXXX)!");
        return;
    }

    const cleanNum = cleanBDPhoneNumber(phone);
    if (!cleanNum || cleanNum.length !== 11) {
        alert("সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন!");
        return;
    }

    const mosqueName = state.settings.mosque_name || DEFAULT_SETTINGS.mosque_name;
    const testMsg = `${mosqueName}: এসএমএস গেটওয়ে টেস্ট বার্তা সফলভাবে পৌঁছেছে।`;

    const btn = event?.currentTarget || event?.target;
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> পাঠানো হচ্ছে...';
    }

    try {
        const res = await sendBulkSmsDhakaApi({
            apikey: key,
            callerID: caller,
            number: cleanNum,
            message: testMsg
        });

        if (res.success) {
            alert(`টেস্ট এসএমএস সফলভাবে পাঠানো হয়েছে!\nনম্বর: ${cleanNum}\nবার্তা: ${testMsg}`);
        } else {
            alert(`টেস্ট এসএমএস পাঠাতে ব্যর্থ হয়েছে!\nকারণ: ${res.message}`);
        }
    } catch (err) {
        alert("ত্রুটি: " + err.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalText;
        }
    }
}
window.sendTestSms = sendTestSms;

// Template string renderer for Due SMS
function renderSmsDueText(template, member, dueAmount) {
    if (!template) template = DEFAULT_SETTINGS.sms_gateway.due_template;
    const mosqueName = state.settings.mosque_name || DEFAULT_SETTINGS.mosque_name;
    const realIndex = (state.members || []).findIndex(m => m.id === member.id) + 1;
    const memberNo = realIndex > 0 ? String(realIndex).padStart(2, '0') : '';

    return template
        .replace(/{name}/g, member.name || '')
        .replace(/{member_no}/g, memberNo ? `সদস্য নং- ${memberNo}` : '')
        .replace(/{due_amount}/g, englishToBanglaNum(dueAmount.toString()))
        .replace(/{mosque_name}/g, mosqueName);
}
window.renderSmsDueText = renderSmsDueText;

// Single Member Due SMS: Open Modal
function openSendMemberDueSmsModal(memberId) {
    const mId = memberId || state.activeMemberId;
    const member = state.members.find(m => m.id === mId);
    if (!member) {
        alert("সদস্য পাওয়া যায়নি!");
        return;
    }

    const dueAmount = calculateMemberTotalDue(member.id);
    if (dueAmount <= 0) {
        alert("এই সদস্যের কোনো বকেয়া চাঁদা নেই।");
        return;
    }

    const cleanPhone = cleanBDPhoneNumber(member.phone);
    if (!cleanPhone || cleanPhone.length !== 11) {
        alert(`সদস্যের সঠিক মোবাইল নম্বর পাওয়া যায়নি (${member.phone || 'দেওয়া নেই'})!`);
        return;
    }

    const gw = state.settings.sms_gateway || {};
    if (!gw.api_key) {
        if (confirm("এসএমএস গেটওয়ের API Key এখনও সেটআপ করা হয়নি। আপনি কি এখন সেটিংস পেজে গিয়ে সেটআপ করতে চান?")) {
            closeModal('member-details-modal');
            switchView('profile');
        }
        return;
    }

    document.getElementById('singleSmsMemberId').value = member.id;
    document.getElementById('singleSmsMemberName').innerText = member.name;
    document.getElementById('singleSmsMemberPhone').innerText = cleanPhone;
    document.getElementById('singleSmsMemberDue').innerText = `৳ ${englishToBanglaNum(dueAmount.toFixed(2))}`;

    const template = gw.due_template || DEFAULT_SETTINGS.sms_gateway.due_template;
    const renderedMsg = renderSmsDueText(template, member, dueAmount);
    
    const textarea = document.getElementById('singleSmsMessage');
    if (textarea) {
        textarea.value = renderedMsg;
        updateSingleSmsCharCounter(renderedMsg);
    }

    const statusBox = document.getElementById('singleSmsStatusContainer');
    if (statusBox) statusBox.style.display = 'none';

    openModal('send-due-sms-modal');
}
window.openSendMemberDueSmsModal = openSendMemberDueSmsModal;

// Single Member Due SMS: Submit
async function sendSingleMemberDueSms() {
    const memberId = document.getElementById('singleSmsMemberId')?.value;
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;

    const message = document.getElementById('singleSmsMessage')?.value.trim();
    if (!message) {
        alert("এসএমএস বার্তা লিখুন!");
        return;
    }

    const gw = state.settings.sms_gateway || {};
    if (!gw.api_key) {
        alert("এসএমএস গেটওয়ের API Key সেট করা নেই!");
        return;
    }

    const btn = document.getElementById('singleSmsSendBtn');
    const statusBox = document.getElementById('singleSmsStatusContainer');
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> পাঠানো হচ্ছে...';
    }

    try {
        const res = await sendBulkSmsDhakaApi({
            apikey: gw.api_key,
            callerID: gw.caller_id || '1234',
            number: member.phone,
            message: message
        });

        if (res.success) {
            if (statusBox) {
                statusBox.style.display = 'block';
                statusBox.style.background = '#e8f5e9';
                statusBox.style.color = '#1b5e20';
                statusBox.style.border = '1px solid #c8e6c9';
                statusBox.innerHTML = '<i class="fa-solid fa-circle-check"></i> সদস্যের কাছে সফলভাবে বকেয়া নোটিশ এসএমএস পৌঁছেছে!';
            }
            setTimeout(() => {
                closeModal('send-due-sms-modal');
                alert(`সদস্য ${member.name}-এর কাছে সফলভাবে বকেয়া নোটিশ এসএমএস পাঠানো হয়েছে।`);
            }, 1200);
        } else {
            if (statusBox) {
                statusBox.style.display = 'block';
                statusBox.style.background = '#ffebee';
                statusBox.style.color = '#c62828';
                statusBox.style.border = '1px solid #ffcdd2';
                statusBox.innerHTML = `<i class="fa-solid fa-circle-xmark"></i> পাঠাতে ব্যর্থ: ${res.message}`;
            }
        }
    } catch (err) {
        if (statusBox) {
            statusBox.style.display = 'block';
            statusBox.style.background = '#ffebee';
            statusBox.style.color = '#c62828';
            statusBox.style.border = '1px solid #ffcdd2';
            statusBox.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ত্রুটি: ${err.message}`;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalText;
        }
    }
}
window.sendSingleMemberDueSms = sendSingleMemberDueSms;

// Bulk Due SMS: Open Modal
function openBulkDueSmsModal() {
    const gw = state.settings.sms_gateway || {};
    if (!gw.api_key) {
        alert("বাল্ক এসএমএস পাঠানোর পূর্বে এডমিন সেটিংস থেকে API Key ও Caller ID কনফিগার করুন!");
        switchView('profile');
        return;
    }

    // Filter active members who have dues and valid phone
    const dueMembers = (state.members || []).filter(m => {
        if (!m || m.status === 'Deleted' || m.delete_requested) return false;
        const due = calculateMemberTotalDue(m.id);
        const cleanPhone = cleanBDPhoneNumber(m.phone);
        return due > 0 && cleanPhone.length === 11;
    });

    if (dueMembers.length === 0) {
        alert("বর্তমানে বকেয়া রয়েছে এবং বৈধ মোবাইল নম্বর আছে এমন কোনো সদস্য পাওয়া যায়নি।");
        return;
    }

    const container = document.getElementById('bulkDueMembersList');
    if (!container) return;
    container.innerHTML = '';

    dueMembers.forEach((m, idx) => {
        const due = calculateMemberTotalDue(m.id);
        const cleanPhone = cleanBDPhoneNumber(m.phone);
        const realIndex = state.members.findIndex(mem => mem.id === m.id) + 1;
        const displayNum = realIndex > 0 ? String(realIndex).padStart(2, '0') : (idx + 1);

        const row = document.createElement('div');
        row.className = 'bulk-due-member-row';
        row.id = `bulkRow_${m.id}`;
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.justifyContent = 'space-between';
        row.style.padding = '8px 10px';
        row.style.borderBottom = '1px solid #edf2f7';
        row.style.fontSize = '12px';

        row.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px;">
                <input type="checkbox" class="bulk-due-chk" data-member-id="${m.id}" data-due="${due}" checked onchange="updateBulkDueSelectedCount()" style="cursor: pointer; width: 14px; height: 14px;">
                <div>
                    <strong style="color: #2d3748;">সদস্য নং- ${displayNum}: ${m.name}</strong>
                    <div style="font-size: 10.5px; color: #0277bd;">
                        <i class="fa-solid fa-phone"></i> ${cleanPhone}
                    </div>
                </div>
            </div>
            <div style="text-align: right;">
                <div style="font-weight: bold; color: var(--danger-color);">৳ ${englishToBanglaNum(due.toFixed(2))}</div>
                <span class="bulk-sms-status" id="bulkStatus_${m.id}" style="font-size: 10px; color: #888;">অপেক্ষমাণ</span>
            </div>
        `;
        container.appendChild(row);
    });

    document.getElementById('bulkDueTotalMembersCount').innerText = englishToBanglaNum(dueMembers.length.toString());
    document.getElementById('bulkDueSelectedMembersCount').innerText = englishToBanglaNum(dueMembers.length.toString());
    document.getElementById('bulkDueSelectAll').checked = true;

    // Preview template for the first member
    const tpl = gw.due_template || DEFAULT_SETTINGS.sms_gateway.due_template;
    const sampleDue = calculateMemberTotalDue(dueMembers[0].id);
    const previewText = renderSmsDueText(tpl, dueMembers[0], sampleDue);
    const previewEl = document.getElementById('bulkDueMessagePreview');
    if (previewEl) previewEl.innerText = `"${previewText}"`;

    // Reset progress bar
    const progBox = document.getElementById('bulkDueProgressContainer');
    if (progBox) progBox.style.display = 'none';

    openModal('bulk-due-sms-modal');
}
window.openBulkDueSmsModal = openBulkDueSmsModal;

function toggleBulkDueSelectAll(checked) {
    const checkboxes = document.querySelectorAll('.bulk-due-chk');
    checkboxes.forEach(cb => cb.checked = checked);
    updateBulkDueSelectedCount();
}
window.toggleBulkDueSelectAll = toggleBulkDueSelectAll;

function updateBulkDueSelectedCount() {
    const checkboxes = document.querySelectorAll('.bulk-due-chk:checked');
    const countEl = document.getElementById('bulkDueSelectedMembersCount');
    if (countEl) countEl.innerText = englishToBanglaNum(checkboxes.length.toString());
}
window.updateBulkDueSelectedCount = updateBulkDueSelectedCount;

// Bulk Due SMS: Execute sending
async function sendBulkDueSms() {
    const checkboxes = Array.from(document.querySelectorAll('.bulk-due-chk:checked'));
    if (checkboxes.length === 0) {
        alert("অনুগ্রহ করে অন্তত একজন সদস্য নির্বাচন করুন!");
        return;
    }

    const gw = state.settings.sms_gateway || {};
    if (!gw.api_key) {
        alert("এসএমএস গেটওয়ের API Key সেট করা নেই!");
        return;
    }

    const total = checkboxes.length;
    if (!confirm(`আপনি কি নিশ্চিতভাবে নির্বাচিত ${englishToBanglaNum(total.toString())} জন সদস্যকে বকেয়া নোটিশ এসএমএস পাঠাতে চান?`)) {
        return;
    }

    const sendBtn = document.getElementById('bulkDueSendBtn');
    const progBox = document.getElementById('bulkDueProgressContainer');
    const progBar = document.getElementById('bulkDueProgressBar');
    const progText = document.getElementById('bulkDueProgressText');
    const progPercent = document.getElementById('bulkDueProgressPercent');

    if (progBox) progBox.style.display = 'block';
    if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> পাঠানো হচ্ছে...';
    }

    let successCount = 0;
    let failedCount = 0;
    const tpl = gw.due_template || DEFAULT_SETTINGS.sms_gateway.due_template;

    for (let i = 0; i < total; i++) {
        const cb = checkboxes[i];
        const mId = cb.getAttribute('data-member-id');
        const member = state.members.find(m => m.id === mId);
        const statusEl = document.getElementById(`bulkStatus_${mId}`);

        if (!member) continue;

        const due = calculateMemberTotalDue(member.id);
        const cleanPhone = cleanBDPhoneNumber(member.phone);
        const msg = renderSmsDueText(tpl, member, due);

        if (statusEl) {
            statusEl.innerText = 'পাঠানো হচ্ছে...';
            statusEl.style.color = '#0288d1';
        }

        try {
            const res = await sendBulkSmsDhakaApi({
                apikey: gw.api_key,
                callerID: gw.caller_id || '1234',
                number: cleanPhone,
                message: msg
            });

            if (res.success) {
                successCount++;
                if (statusEl) {
                    statusEl.innerText = '✓ সফল';
                    statusEl.style.color = '#2e7d32';
                    statusEl.style.fontWeight = 'bold';
                }
            } else {
                failedCount++;
                if (statusEl) {
                    statusEl.innerText = `✗ ব্যর্থ (${res.message || 'ত্রুটি'})`;
                    statusEl.style.color = '#c62828';
                }
            }
        } catch (err) {
            failedCount++;
            if (statusEl) {
                statusEl.innerText = `✗ ত্রুটি`;
                statusEl.style.color = '#c62828';
            }
        }

        // Update progress bar
        const progress = Math.round(((i + 1) / total) * 100);
        if (progBar) progBar.style.width = `${progress}%`;
        if (progPercent) progPercent.innerText = `${englishToBanglaNum(progress.toString())}%`;
        if (progText) progText.innerText = `পাঠানো হচ্ছে: ${englishToBanglaNum((i + 1).toString())}/${englishToBanglaNum(total.toString())}`;

        // Delay 250ms between requests to respect rate-limit
        await new Promise(resolve => setTimeout(resolve, 250));
    }

    if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = '<i class="fa-solid fa-check-double"></i> সম্পন্ন হয়েছে';
    }
    if (progText) {
        progText.innerText = `সম্পন্ন! সফল: ${englishToBanglaNum(successCount.toString())} টি, ব্যর্থ: ${englishToBanglaNum(failedCount.toString())} টি`;
    }

    alert(`বাল্ক এসএমএস প্রেরণ সম্পন্ন হয়েছে!\n\n• সফল: ${englishToBanglaNum(successCount.toString())} জন\n• ব্যর্থ: ${englishToBanglaNum(failedCount.toString())} জন`);
}
window.sendBulkDueSms = sendBulkDueSms;

function scrollToCashierBankTransfer() {
    const el = document.getElementById('cashierBankTransferSection');
    if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        el.style.boxShadow = '0 0 0 3px rgba(2, 136, 209, 0.4)';
        setTimeout(() => { el.style.boxShadow = ''; }, 1500);
    }
}
window.scrollToCashierBankTransfer = scrollToCashierBankTransfer;
