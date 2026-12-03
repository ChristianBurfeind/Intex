// Load the existing database configuration from the injected AWS secret without exposing credentials.
// Resolve database settings before the database pool is constructed.
function configureDatabase(env = process.env) {
    if (!env.SRCA_DATABASE_SECRET)
        return;
    let config;
    try {
        config = JSON.parse(env.SRCA_DATABASE_SECRET);
    }
    catch {
        throw new Error('SRCA_DATABASE_SECRET must contain a JSON object.');
    }
    const port = Number(config?.port ?? 5432);
    if (!config || !['username',
        'password',
        'host',
        'dbname'].every(key => typeof config[key] === 'string' &&
            config[key].length > 0) ||
        !/^[a-z0-9.-]+$/i.test(config.host) ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535) {
        throw new Error('SRCA_DATABASE_SECRET has invalid database connection fields.');
    }
    if (!env.DB_CA_FILE)
        throw new Error('Configure DB_CA_FILE for the Aurora connection.');
    const encode = encodeURIComponent;
    env.DATABASE_URL = `postgresql://${encode(config.username)}:${encode(config.password)}@${config.host}:${port}/${encode(config.dbname)}`;
    env.DB_SSL = 'true';
}
module.exports = { configureDatabase };
