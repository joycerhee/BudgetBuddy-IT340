'use strict';

/*
 * Persistence for BudgetBuddy.
 * MONGO_URL uses MongoDB (the Database VM). With no URL, a JSON file keeps
 * the same records so the app can run before that VM is reachable.
 */

const fs = require('fs');
const path = require('path');
const { MongoClient, ObjectId } = require('mongodb');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function transactionMatches(row, filter) {
  if (filter.type && row.type !== filter.type) return false;
  if (filter.category && row.category !== filter.category) return false;
  if (filter.from && row.date < filter.from) return false;
  if (filter.to && row.date > filter.to) return false;
  if (filter.q && row.description.toLowerCase().indexOf(String(filter.q).toLowerCase()) === -1) return false;
  return true;
}

function mongoTransactionQuery(userId, filter) {
  const query = { userId: userId };
  if (filter.type) query.type = filter.type;
  if (filter.category) query.category = filter.category;
  if (filter.from || filter.to) {
    query.date = {};
    if (filter.from) query.date.$gte = filter.from;
    if (filter.to) query.date.$lte = filter.to;
  }
  if (filter.q) query.description = { $regex: escapeRegex(filter.q), $options: 'i' };
  return query;
}

function asId(value) {
  if (value instanceof ObjectId) return value.toHexString();
  return String(value);
}

function toObjectId(id) {
  if (typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)) return new ObjectId(id);
  return null;
}

function createFileStore(filePath) {
  const file = filePath || path.join(__dirname, '..', 'data', 'store.json');
  let chain = Promise.resolve();

  function read() {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      return {
        users: [],
        sessions: [],
        challenges: [],
        transactions: [],
        budgets: [],
        goals: [],
        debts: [],
        logs: []
      };
    }
  }

  function write(data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }

  function update(fn) {
    const run = chain.then(async function () {
      const data = read();
      const result = await fn(data);
      write(data);
      return result;
    });
    chain = run.then(function () {}, function () {});
    return run;
  }

  return {
    kind: 'file',
    async close() {},
    insertUser(doc) {
      return update(function (data) {
        if (data.users.some(function (user) { return user.email === doc.email; })) {
          const err = new Error('duplicate');
          err.code = 11000;
          throw err;
        }
        const user = Object.assign({ id: doc.id }, doc);
        data.users.push(user);
        return user;
      });
    },
    findUserByEmail(email) {
      return update(function (data) {
        return data.users.find(function (user) { return user.email === email; }) || null;
      });
    },
    findUserById(id) {
      return update(function (data) {
        return data.users.find(function (user) { return user.id === id; }) || null;
      });
    },
    updateUserPassword(id, passwordHash) {
      return update(function (data) {
        const user = data.users.find(function (row) { return row.id === id; });
        if (!user) return false;
        user.passwordHash = passwordHash;
        return true;
      });
    },
    insertSession(doc) {
      return update(function (data) {
        data.sessions.push(doc);
        return doc;
      });
    },
    findSession(tokenHash, now) {
      return update(function (data) {
        return data.sessions.find(function (session) {
          return session.tokenHash === tokenHash && new Date(session.expiresAt).getTime() > now.getTime();
        }) || null;
      });
    },
    deleteSession(tokenHash) {
      return update(function (data) {
        data.sessions = data.sessions.filter(function (session) { return session.tokenHash !== tokenHash; });
      });
    },
    insertChallenge(doc) {
      return update(function (data) {
        data.challenges.push(doc);
        return doc;
      });
    },
    findChallenge(id) {
      return update(function (data) {
        return data.challenges.find(function (row) { return row.id === id; }) || null;
      });
    },
    saveChallenge(doc) {
      return update(function (data) {
        const index = data.challenges.findIndex(function (row) { return row.id === doc.id; });
        if (index === -1) return null;
        data.challenges[index] = doc;
        return doc;
      });
    },
    deleteChallenge(id) {
      return update(function (data) {
        data.challenges = data.challenges.filter(function (row) { return row.id !== id; });
      });
    },
    insertLog(doc) {
      return update(function (data) {
        data.logs.push(doc);
        if (data.logs.length > 500) data.logs.splice(0, data.logs.length - 500);
        return doc;
      });
    },
    listLogs(userId) {
      return update(function (data) {
        return data.logs.filter(function (row) { return row.userId === userId; }).slice(-40).reverse();
      });
    },
    updateUserTotp(id, totp) {
      return update(function (data) {
        const user = data.users.find(function (row) { return row.id === id; });
        if (!user) return false;
        user.totp = totp;
        return true;
      });
    },
    updateUserName(id, name) {
      return update(function (data) {
        const user = data.users.find(function (row) { return row.id === id; });
        if (!user) return false;
        user.name = name;
        return true;
      });
    },
    countTransactions(userId) {
      return update(function (data) {
        return data.transactions.filter(function (row) { return row.userId === userId; }).length;
      });
    },
    insertTransaction(doc) {
      return update(function (data) {
        data.transactions.push(doc);
        return doc;
      });
    },
    listTransactions(userId, filter) {
      return update(function (data) {
        return data.transactions.filter(function (row) {
          return row.userId === userId && transactionMatches(row, filter || {});
        }).sort(function (a, b) {
          if (a.date === b.date) return a.createdAt < b.createdAt ? 1 : -1;
          return a.date < b.date ? 1 : -1;
        }).slice(0, filter && filter.limit ? filter.limit : 200);
      });
    },
    findTransaction(userId, id) {
      return update(function (data) {
        return data.transactions.find(function (row) { return row.userId === userId && row.id === id; }) || null;
      });
    },
    saveTransaction(doc) {
      return update(function (data) {
        const index = data.transactions.findIndex(function (row) {
          return row.userId === doc.userId && row.id === doc.id;
        });
        if (index === -1) return null;
        data.transactions[index] = doc;
        return doc;
      });
    },
    deleteTransaction(userId, id) {
      return update(function (data) {
        const before = data.transactions.length;
        data.transactions = data.transactions.filter(function (row) {
          return !(row.userId === userId && row.id === id);
        });
        return data.transactions.length !== before;
      });
    },
    listBudgets(userId, month) {
      return update(function (data) {
        return data.budgets.filter(function (row) {
          return row.userId === userId && row.month === month;
        });
      });
    },
    saveBudget(doc) {
      return update(function (data) {
        const index = data.budgets.findIndex(function (row) {
          return row.userId === doc.userId && row.month === doc.month && row.category === doc.category;
        });
        if (index === -1) {
          data.budgets.push(doc);
          return doc;
        }
        data.budgets[index].limitCents = doc.limitCents;
        return data.budgets[index];
      });
    },
    deleteBudget(userId, id) {
      return update(function (data) {
        const before = data.budgets.length;
        data.budgets = data.budgets.filter(function (row) {
          return !(row.userId === userId && row.id === id);
        });
        return data.budgets.length !== before;
      });
    },
    listGoals(userId) {
      return update(function (data) {
        return data.goals.filter(function (row) { return row.userId === userId; });
      });
    },
    saveGoal(doc) {
      return update(function (data) {
        const index = data.goals.findIndex(function (row) {
          return row.userId === doc.userId && row.id === doc.id;
        });
        if (index === -1) {
          data.goals.push(doc);
          return doc;
        }
        data.goals[index] = doc;
        return doc;
      });
    },
    findGoal(userId, id) {
      return update(function (data) {
        return data.goals.find(function (row) { return row.userId === userId && row.id === id; }) || null;
      });
    },
    deleteGoal(userId, id) {
      return update(function (data) {
        const before = data.goals.length;
        data.goals = data.goals.filter(function (row) {
          return !(row.userId === userId && row.id === id);
        });
        return data.goals.length !== before;
      });
    },
    listDebts(userId) {
      return update(function (data) {
        return (data.debts || []).filter(function (row) { return row.userId === userId; });
      });
    },
    findDebt(userId, id) {
      return update(function (data) {
        return (data.debts || []).find(function (row) { return row.userId === userId && row.id === id; }) || null;
      });
    },
    saveDebt(doc) {
      return update(function (data) {
        data.debts = data.debts || [];
        const index = data.debts.findIndex(function (row) {
          return row.userId === doc.userId && row.id === doc.id;
        });
        if (index === -1) data.debts.push(doc);
        else data.debts[index] = doc;
        return doc;
      });
    },
    deleteDebt(userId, id) {
      return update(function (data) {
        data.debts = data.debts || [];
        const before = data.debts.length;
        data.debts = data.debts.filter(function (row) {
          return !(row.userId === userId && row.id === id);
        });
        return data.debts.length !== before;
      });
    }
  };
}

function createMongoStore(db) {
  const users = db.collection('users');
  const sessions = db.collection('sessions');
  const challenges = db.collection('challenges');
  const logs = db.collection('logs');
  const transactions = db.collection('transactions');
  const budgets = db.collection('budgets');
  const goals = db.collection('goals');
  const debts = db.collection('debts');

  function debtFrom(row) {
    if (!row) return null;
    return {
      id: row._id,
      userId: row.userId,
      name: row.name,
      type: row.type,
      balanceCents: row.balanceCents,
      rateBp: row.rateBp,
      minimumCents: row.minimumCents,
      createdAt: row.createdAt
    };
  }

  function userFrom(doc) {
    if (!doc) return null;
    return {
      id: asId(doc._id),
      name: doc.name,
      email: doc.email,
      passwordHash: doc.passwordHash,
      createdAt: doc.createdAt,
      totp: doc.totp || null
    };
  }

  return {
    kind: 'mongo',
    async close() {},
    async insertUser(doc) {
      const result = await users.insertOne({
        name: doc.name,
        email: doc.email,
        passwordHash: doc.passwordHash,
        createdAt: doc.createdAt
      });
      return userFrom(Object.assign({ _id: result.insertedId }, doc));
    },
    async findUserByEmail(email) {
      return userFrom(await users.findOne({ email: email }));
    },
    async findUserById(id) {
      const oid = toObjectId(id);
      if (!oid) return null;
      return userFrom(await users.findOne({ _id: oid }));
    },
    async updateUserPassword(id, passwordHash) {
      const oid = toObjectId(id);
      if (!oid) return false;
      const result = await users.updateOne({ _id: oid }, { $set: { passwordHash: passwordHash } });
      return result.matchedCount === 1;
    },
    async insertSession(doc) {
      await sessions.insertOne({
        tokenHash: doc.tokenHash,
        userId: toObjectId(doc.userId),
        expiresAt: new Date(doc.expiresAt)
      });
      return doc;
    },
    async findSession(tokenHash, now) {
      const doc = await sessions.findOne({ tokenHash: tokenHash, expiresAt: { $gt: now } });
      if (!doc) return null;
      return { tokenHash: doc.tokenHash, userId: asId(doc.userId), expiresAt: doc.expiresAt };
    },
    async deleteSession(tokenHash) {
      await sessions.deleteOne({ tokenHash: tokenHash });
    },
    async insertChallenge(doc) {
      await challenges.insertOne({
        _id: doc.id,
        userId: doc.userId ? toObjectId(doc.userId) : null,
        purpose: doc.purpose,
        codeHash: doc.codeHash,
        expiresAt: new Date(doc.expiresAt),
        attempts: doc.attempts,
        remember: !!doc.remember,
        email: doc.email
      });
      return doc;
    },
    async findChallenge(id) {
      if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return null;
      const doc = await challenges.findOne({ _id: id });
      if (!doc) return null;
      return {
        id: doc._id,
        userId: doc.userId ? asId(doc.userId) : null,
        purpose: doc.purpose,
        codeHash: doc.codeHash,
        expiresAt: doc.expiresAt,
        attempts: doc.attempts,
        remember: !!doc.remember,
        email: doc.email
      };
    },
    async saveChallenge(doc) {
      await challenges.updateOne({ _id: doc.id }, {
        $set: {
          codeHash: doc.codeHash,
          expiresAt: new Date(doc.expiresAt),
          attempts: doc.attempts
        }
      });
      return doc;
    },
    async deleteChallenge(id) {
      await challenges.deleteOne({ _id: id });
    },
    async insertLog(doc) {
      await logs.insertOne({
        time: doc.time,
        event: doc.event,
        userId: doc.userId,
        ip: doc.ip || '',
        email: doc.email || ''
      });
      return doc;
    },
    async listLogs(userId) {
      const rows = await logs.find({ userId: userId }).sort({ time: -1 }).limit(40).toArray();
      return rows.map(function (row) {
        return { time: row.time, event: row.event, ip: row.ip || '', email: row.email || '' };
      });
    },
    async updateUserTotp(id, totp) {
      const oid = toObjectId(id);
      if (!oid) return false;
      const result = await users.updateOne({ _id: oid }, { $set: { totp: totp } });
      return result.matchedCount === 1;
    },
    async updateUserName(id, name) {
      const oid = toObjectId(id);
      if (!oid) return false;
      const result = await users.updateOne({ _id: oid }, { $set: { name: name } });
      return result.matchedCount === 1;
    },
    async countTransactions(userId) {
      return transactions.countDocuments({ userId: userId });
    },
    async insertTransaction(doc) {
      await transactions.insertOne({
        _id: doc.id,
        userId: doc.userId,
        type: doc.type,
        category: doc.category,
        description: doc.description,
        date: doc.date,
        amountCents: doc.amountCents,
        createdAt: doc.createdAt
      });
      return doc;
    },
    async listTransactions(userId, filter) {
      const safe = filter || {};
      const limit = safe.limit || 200;
      const rows = await transactions.find(mongoTransactionQuery(userId, safe)).sort({ date: -1, createdAt: -1 }).limit(limit).toArray();
      return rows.map(function (row) {
        return {
          id: row._id,
          userId: row.userId,
          type: row.type,
          category: row.category,
          description: row.description,
          date: row.date,
          amountCents: row.amountCents,
          createdAt: row.createdAt
        };
      });
    },
    async findTransaction(userId, id) {
      const row = await transactions.findOne({ _id: id, userId: userId });
      if (!row) return null;
      return {
        id: row._id,
        userId: row.userId,
        type: row.type,
        category: row.category,
        description: row.description,
        date: row.date,
        amountCents: row.amountCents,
        createdAt: row.createdAt
      };
    },
    async saveTransaction(doc) {
      const result = await transactions.updateOne({ _id: doc.id, userId: doc.userId }, {
        $set: {
          type: doc.type,
          category: doc.category,
          description: doc.description,
          date: doc.date,
          amountCents: doc.amountCents
        }
      });
      return result.matchedCount === 1 ? doc : null;
    },
    async deleteTransaction(userId, id) {
      const result = await transactions.deleteOne({ _id: id, userId: userId });
      return result.deletedCount === 1;
    },
    async listBudgets(userId, month) {
      const rows = await budgets.find({ userId: userId, month: month }).toArray();
      return rows.map(function (row) {
        return { id: row._id, userId: row.userId, month: row.month, category: row.category, limitCents: row.limitCents };
      });
    },
    async saveBudget(doc) {
      const existing = await budgets.findOne({ userId: doc.userId, month: doc.month, category: doc.category });
      if (!existing) {
        await budgets.insertOne({
          _id: doc.id,
          userId: doc.userId,
          month: doc.month,
          category: doc.category,
          limitCents: doc.limitCents
        });
        return doc;
      }
      await budgets.updateOne({ _id: existing._id }, { $set: { limitCents: doc.limitCents } });
      return { id: existing._id, userId: doc.userId, month: doc.month, category: doc.category, limitCents: doc.limitCents };
    },
    async deleteBudget(userId, id) {
      const result = await budgets.deleteOne({ _id: id, userId: userId });
      return result.deletedCount === 1;
    },
    async listGoals(userId) {
      const rows = await goals.find({ userId: userId }).sort({ createdAt: 1 }).toArray();
      return rows.map(function (row) {
        return {
          id: row._id,
          userId: row.userId,
          name: row.name,
          targetCents: row.targetCents,
          savedCents: row.savedCents,
          createdAt: row.createdAt
        };
      });
    },
    async findGoal(userId, id) {
      const row = await goals.findOne({ _id: id, userId: userId });
      if (!row) return null;
      return {
        id: row._id,
        userId: row.userId,
        name: row.name,
        targetCents: row.targetCents,
        savedCents: row.savedCents,
        createdAt: row.createdAt
      };
    },
    async saveGoal(doc) {
      const existing = await goals.findOne({ _id: doc.id, userId: doc.userId });
      if (!existing) {
        await goals.insertOne({
          _id: doc.id,
          userId: doc.userId,
          name: doc.name,
          targetCents: doc.targetCents,
          savedCents: doc.savedCents,
          createdAt: doc.createdAt
        });
        return doc;
      }
      await goals.updateOne({ _id: doc.id, userId: doc.userId }, {
        $set: { name: doc.name, targetCents: doc.targetCents, savedCents: doc.savedCents }
      });
      return doc;
    },
    async deleteGoal(userId, id) {
      const result = await goals.deleteOne({ _id: id, userId: userId });
      return result.deletedCount === 1;
    },
    async listDebts(userId) {
      const rows = await debts.find({ userId: userId }).toArray();
      return rows.map(debtFrom);
    },
    async findDebt(userId, id) {
      return debtFrom(await debts.findOne({ _id: id, userId: userId }));
    },
    async saveDebt(doc) {
      await debts.replaceOne({ _id: doc.id, userId: doc.userId }, {
        userId: doc.userId,
        name: doc.name,
        type: doc.type,
        balanceCents: doc.balanceCents,
        rateBp: doc.rateBp,
        minimumCents: doc.minimumCents,
        createdAt: doc.createdAt
      }, { upsert: true });
      return doc;
    },
    async deleteDebt(userId, id) {
      const result = await debts.deleteOne({ _id: id, userId: userId });
      return result.deletedCount === 1;
    },
    async ensureIndexes() {
      await users.createIndex({ email: 1 }, { unique: true });
      await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await sessions.createIndex({ tokenHash: 1 });
      await challenges.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await transactions.createIndex({ userId: 1, date: -1 });
      await budgets.createIndex({ userId: 1, month: 1, category: 1 }, { unique: true });
      await goals.createIndex({ userId: 1 });
      await debts.createIndex({ userId: 1 });
    }
  };
}

async function openStore() {
  const url = process.env.MONGO_URL;
  if (!url) return createFileStore(process.env.DATA_FILE);
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  const db = client.db(process.env.DB_NAME || 'budgetbuddy');
  const store = createMongoStore(db);
  store.close = function () { return client.close(); };
  await store.ensureIndexes();
  return store;
}

module.exports = { createFileStore, createMongoStore, openStore };
