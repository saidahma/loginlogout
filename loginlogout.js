const express = require('express');
const { Sequelize, DataTypes } = require('sequelize');
const jwt = require('jsonwebtoken');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const JWT_SECRET_KEY = "ufc_championship_secret_key_777";

// ============ 1. DATABASE CONFIGURATION ============
const sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: './ufc_stats.db', // Yangi UFC bazasi
    logging: false
});

// Jangchilar jadvali
const Fighter = sequelize.define('Fighter', {
    name: { type: DataTypes.STRING, unique: true, allowNull: false },
    weightClass: { type: DataTypes.STRING, defaultValue: "Lightweight" } // Vazni
}, { timestamps: false });

// Janglar jadvali
const Fight = sequelize.define('Fight', {
    fightDate: { type: DataTypes.DATEONLY, allowNull: false },
    fighter1Score: { type: DataTypes.INTEGER, allowNull: false }, // 1-jangchi ochkosi (masalan: 30)
    fighter2Score: { type: DataTypes.INTEGER, allowNull: false }, // 2-jangchi ochkosi (masalan: 27)
    isKO: { type: DataTypes.BOOLEAN, defaultValue: false } // Nokaut bo'ldimi?
}, { timestamps: false });

// Rishtalar (Relationships)
Fighter.hasMany(Fight, { foreignKey: 'fighter1Id' });
Fighter.hasMany(Fight, { foreignKey: 'fighter2Id' });
Fight.belongsTo(Fighter, { as: 'Fighter1', foreignKey: 'fighter1Id' });
Fight.belongsTo(Fighter, { as: 'Fighter2', foreignKey: 'fighter2Id' });

const MOCK_ADMIN = { username: "admin", password: "123" };

// ============ 2. JWT MIDDLEWARE (SOQCHI) ============
function verifyJWTToken(req, res, next) {
    let token = req.headers['authorization'] || req.query.token;
    if (!token) return showLoginHTML(res);

    if (token.startsWith('Bearer ')) {
        token = token.slice(7, token.length).trim();
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET_KEY);
        req.user = decoded;
        next();
    } catch (err) {
        return res.send("<h2>❌ Token xato yoki muddati o'tgan!</h2><a href='/'>Qayta kirish</a>");
    }
}

// ============ 3. AUTH ENDPOINTS ============
app.post('/auth/login', (req, res) => {
    const { username, password } = req.body;
    if (username === MOCK_ADMIN.username && password === MOCK_ADMIN.password) {
        const token = jwt.sign({ user: username, role: "ufc_admin" }, JWT_SECRET_KEY, { expiresIn: '15m' });
        return res.redirect(`/?token=${token}`);
    } else {
        return res.send("<h2>❌ Login yoki parol xato!</h2><a href='/'>Orqaga qaytish</a>");
    }
});

// ============ 4. REST API: SOF SQL QUERY ORQALI UFC REYTINGINI HISOBLaSh ============
app.get('/api/standings', verifyJWTToken, async (req, res) => {
    // Ushbu SQL so'rovi barcha janglarni tahlil qilib, kim ko'p yutganini hisoblaydi
    const sqlQuery = `
        SELECT 
            f.name AS fighter,
            COUNT(*) AS total_fights,
            SUM(CASE WHEN stats.myScore > stats.oppScore THEN 1 ELSE 0 END) AS wins,
            SUM(CASE WHEN stats.myScore < stats.oppScore THEN 1 ELSE 0 END) AS losses,
            SUM(CASE WHEN stats.myScore > stats.oppScore AND stats.isKnockout = 1 THEN 1 ELSE 0 END) AS ko_wins,
            SUM(CASE WHEN stats.myScore > stats.oppScore THEN 3 ELSE 0 END) AS ufc_points
        FROM (
            SELECT fighter1Id AS fighterId, fighter1Score AS myScore, fighter2Score AS oppScore, isKO AS isKnockout FROM Fights
            UNION ALL
            SELECT fighter2Id AS fighterId, fighter2Score AS myScore, fighter1Score AS oppScore, isKO AS isKnockout FROM Fights
        ) AS stats
        JOIN Fighters f ON f.id = stats.fighterId
        GROUP BY stats.fighterId
        ORDER BY ufc_points DESC, ko_wins DESC;
    `;

    try {
        const results = await sequelize.query(sqlQuery, { type: Sequelize.QueryTypes.SELECT });
        const standings = results.map((row, index) => ({ rank: index + 1, ...row }));
        res.json(standings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============ 5. WEB HOMEPAGE (/) ============
app.get('/', verifyJWTToken, async (req, res) => {
    const currentToken = req.query.token;
    try {
        const fights = await Fight.findAll({
            include: [{ model: Fighter, as: 'Fighter1' }, { model: Fighter, as: 'Fighter2' }],
            order: [['fightDate', 'DESC']]
        });

        let html = `
        <!DOCTYPE html>
        <html>
        <head>
            <title>UFC/MMA Stats Dashboard</title>
            <style>
                body { font-family: 'Impact', sans-serif; margin: 30px; background: #111; color: #fff; }
                .header-bar { display: flex; justify-content: space-between; align-items: center; background: #222; padding: 15px 20px; border-left: 5px solid #e50914; border-radius: 4px;}
                .token-box { background: #333; padding: 5px; font-family: monospace; font-size: 11px; word-break: break-all; max-width: 400px; color: #ffc107; }
                .logout-btn { background: #e50914; color: white; padding: 8px 15px; text-decoration: none; border-radius: 3px; font-weight: bold; }
                .api-btn { background: #00bcd4; color: white; padding: 8px 15px; text-decoration: none; border-radius: 3px; font-weight: bold; margin-right: 10px; }
                table { width: 100%; max-width: 800px; margin: 30px auto; border-collapse: collapse; background: #1a1a1a; box-shadow: 0 4px 10px rgba(0,0,0,0.5); }
                th, td { padding: 15px; border: 1px solid #333; text-align: center; }
                th { background: #e50914; color: white; text-transform: uppercase; }
                tr:nth-child(even) { background: #222; }
                .win { color: #4caf50; font-weight: bold; }
            </style>
        </head>
        <body>
            <div class="header-bar">
                <div>
                    👤 VIP USER: <strong>${req.user.user}</strong> (${req.user.role})<br><br>
                    <div class="token-box">🔑 JWT TOKEN active:<br>${currentToken}</div>
                </div>
                <div>
                    <a href="/api/standings?token=${currentToken}" target="_blank" class="api-btn">📊 SQL REYTING API</a>
                    <a href="/" class="logout-btn">LOGOUT</a>
                </div>
            </div>
            <h1 style="text-align:center; color:#e50914; font-size:40px; letter-spacing:2px;">🥊 UFC OCTAGON FIGHT LOGS 🥊</h1>
            <table>
                <thead>
                    <tr><th>Sana</th><th>Fighter 1 (Red)</th><th>Fighter 2 (Blue)</th><th>Natija (Ochkolar)</th><th>Metod</th></tr>
                </thead>
                <tbody>`;

        fights.forEach(f => {
            const method = f.isKO ? "💥 KO/TKO (Nokaut)" : "📋 Decision (Hakamlar qarori)";
            html += `
                <tr>
                    <td>${f.fightDate}</td>
                    <td class="${f.fighter1Score > f.fighter2Score ? 'win' : ''}">${f.Fighter1.name}</td>
                    <td class="${f.fighter2Score > f.fighter1Score ? 'win' : ''}">${f.Fighter2.name}</td>
                    <td>${f.fighter1Score} - ${f.fighter2Score}</td>
                    <td>${method}</td>
                </tr>`;
        });

        html += `</tbody></table></body></html>`;
        res.send(html);
    } catch (err) {
        res.status(500).send("Xatolik: " + err.message);
    }
});

function showLoginHTML(res) {
    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>UFC JWT Login</title>
            <style>
                body { font-family: sans-serif; background: #000; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; color: #fff;}
                .login-box { background: #111; padding: 40px; border-radius: 8px; border: 2px solid #e50914; width: 100%; max-width: 300px; text-align: center;}
                h2 { color: #e50914; margin-bottom: 20px; text-transform: uppercase; }
                input { width: 93%; padding: 10px; margin-bottom: 20px; background: #222; border: 1px solid #444; color: white; border-radius: 4px; }
                button { width: 100%; padding: 12px; background: #e50914; color: white; border: none; border-radius: 4px; font-size: 16px; cursor: pointer; font-weight: bold; text-transform: uppercase;}
            </style>
        </head>
        <body>
            <div class="login-box">
                <h2>🥊 UFC Octagon Access</h2>
                <form action="/auth/login" method="POST">
                    <input type="text" name="username" placeholder="Login (admin)" required>
                    <input type="password" name="password" placeholder="Parol (123)" required>
                    <button type="submit">ENTER OCTAGON</button>
                </form>
            </div>
        </body>
        </html>
    `);
}

// ============ 6. AVTOMATIK UFC JANGChILARINI GENERATSIYa QILISh ============
async function initApp() {
    try {
        await sequelize.sync({ alter: true }); 
        console.log("💾 UFC Ma'lumotlar bazasi tayyor.");

        const count = await Fighter.count();
        if (count === 0) {
            console.log("⏳ UFC afsonalari generatsiya qilinmoqda...");
            
            // Jangchilarni yaratish
            const f1 = await Fighter.create({ name: "Jon Jones" });
            const f2 = await Fighter.create({ name: "Khabib Nurmagomedov" });
            const f3 = await Fighter.create({ name: "Conor McGregor" });
            const f4 = await Fighter.create({ name: "Islam Makhachev" });

            // Tarixiy va qiziqarli janglar tarixini qo'shish
            await Fight.bulkCreate([
                { fightDate: '2025-02-10', fighter1Id: f2.id, fighter2Id: f3.id, fighter1Score: 30, fighter2Score: 24, isKO: true },  // Khabib vs Conor (Khabib yutgan, KO)
                { fightDate: '2025-04-15', fighter1Id: f1.id, fighter2Id: f3.id, fighter1Score: 30, fighter2Score: 27, isKO: false }, // Jon Jones vs Conor
                { fightDate: '2025-05-20', fighter1Id: f4.id, fighter2Id: f3.id, fighter1Score: 30, fighter2Score: 26, isKO: true },  // Islam vs Conor
                { fightDate: '2026-01-12', fighter1Id: f1.id, fighter2Id: f4.id, fighter1Score: 29, fighter2Score: 28, isKO: false }  // Jon Jones vs Islam
            ]);
            console.log("✅ Jangchilar va janglar muvaffaqiyatli yuklandi!");
        }

        app.listen(3000, () => console.log("🥊 UFC JWT Server yoqildi: http://localhost:3000"));
    } catch (error) {
        console.error("❌ Xatolik:", error.message);
    }
}

initApp();