// Jest runs never touch the real data dir: in-memory SQLite + test mode.
process.env.NODE_ENV = 'test';
process.env.SHADDAI_DB_PATH = ':memory:';
