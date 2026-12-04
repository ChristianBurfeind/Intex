const { randomUUID } = require('node:crypto');
const { CognitoIdentityProviderClient, AdminCreateUserCommand, AdminGetUserCommand } =
    require('@aws-sdk/client-cognito-identity-provider');
const db = require('../SRCA-public site/lib/db');

const roles = new Set(['admin', 'editor', 'viewer']);
const shortText = value => typeof value === 'string' ? value.trim() : '';
const poolId = process.env.SRCA_COGNITO_USER_POOL_ID;
const client = poolId ? new CognitoIdentityProviderClient({ region: poolId.split('_')[0], maxAttempts: 1 }) : null;
const columns = 'staff_ref, email, first_name, last_name, role_code, account_status, field_app_access';

function problem(status, message) {
    return Object.assign(new Error(message), { status, staffProblem: true });
}

function account(row) {
    return {
        username: row.staff_ref, email: row.email, name: row.first_name + ' ' + row.last_name,
        firstName: row.first_name, lastName: row.last_name, role: row.role_code,
        active: row.account_status === 'active', fieldAccess: row.field_app_access,
    };
}

async function list(actor) {
    const rows = await db.all(
        "SELECT " + columns + " FROM srca.staff_accounts WHERE NOT starts_with(auth_subject, 'demo:') ORDER BY last_name, first_name, staff_ref"
    );
    return { staff: rows.map(account), username: actor, cognito: true, invitationsEnabled: Boolean(client) };
}

function profile(data) {
    const firstName = shortText(data?.firstName);
    const lastName = shortText(data?.lastName);
    if (!firstName || firstName.length > 60 || !lastName || lastName.length > 60
        || !roles.has(data?.role) || typeof data.fieldAccess !== 'boolean') {
        throw problem(400, 'Enter valid names, a role, and field app access.');
    }
    return { firstName, lastName, role: data.role, fieldAccess: data.fieldAccess };
}

// Serialize staff mutations and recheck the actor after taking the lock.
function change(actor, task) {
    return db.transaction(async tx => {
        await tx.all("SELECT pg_advisory_xact_lock(hashtext('srca.staff-management'))");
        const [admin] = await tx.all(
            "SELECT staff_ref FROM srca.staff_accounts WHERE staff_ref = ? AND role_code = 'admin' AND account_status = 'active' FOR UPDATE",
            [actor]
        );
        if (!admin) throw problem(403, 'Only active admins can manage staff.');
        return task(tx);
    });
}

function audit(tx, actor, action, target) {
    return tx.run(
        "INSERT INTO srca.audit_events (event_ref, actor_ref, action, target_type, target_ref, occurred_at) VALUES (?, ?, ?, 'staff_account', ?, now())",
        [randomUUID(), actor, action, target]
    );
}

async function update(actor, data) {
    const values = profile(data);
    const target = shortText(data.username);
    if (!target || target.length > 100 || typeof data.active !== 'boolean') {
        throw problem(400, 'Select a staff account and access status.');
    }
    return change(actor, async tx => {
        const [staff] = await tx.all(
            "SELECT role_code, account_status, field_app_access FROM srca.staff_accounts WHERE staff_ref = ? AND NOT starts_with(auth_subject, 'demo:') FOR UPDATE",
            [target]
        );
        if (!staff) throw problem(404, 'Staff account not found.');
        const status = data.active ? 'active' : 'inactive';
        if (target === actor && (staff.role_code !== values.role || staff.account_status !== status
            || staff.field_app_access !== values.fieldAccess)) {
            throw problem(409, 'Ask another admin to change your own access.');
        }
        await tx.run(
            'UPDATE srca.staff_accounts SET first_name = ?, last_name = ?, role_code = ?, account_status = ?, field_app_access = ? WHERE staff_ref = ?',
            [values.firstName, values.lastName, values.role, status, values.fieldAccess, target]
        );
        await audit(tx, actor, 'staff_updated', target);
        return { username: target };
    });
}

function send(command) {
    return client.send(command, { abortSignal: AbortSignal.timeout(10000) });
}

async function deliver(email, subject) {
    const user = await send(new AdminGetUserCommand({ UserPoolId: poolId, Username: email }));
    if (user.UserAttributes?.find(attribute => attribute.Name === 'sub')?.Value !== subject
        || user.UserStatus !== 'FORCE_CHANGE_PASSWORD' || !user.Enabled) {
        throw problem(409, 'Only a linked, enabled account awaiting its first sign-in can be re-invited.');
    }
    await send(new AdminCreateUserCommand({
        UserPoolId: poolId, Username: email, MessageAction: 'RESEND',
        DesiredDeliveryMediums: ['EMAIL'],
    }));
}

async function invite(actor, data) {
    if (!client) throw problem(503, 'Cognito invitations are not configured.');
    if (data?.action === 'resend') {
        const target = shortText(data.username);
        await change(actor, async tx => {
            const [staff] = await tx.all(
                "SELECT email, auth_subject FROM srca.staff_accounts WHERE staff_ref = ? AND account_status = 'active' FOR UPDATE",
                [target]
            );
            if (!staff) throw problem(404, 'Active staff account not found.');
            await deliver(staff.email, staff.auth_subject);
            await audit(tx, actor, 'staff_invite_resent', target);
        });
        return { username: target, invited: true };
    }
    const values = profile(data);
    const email = shortText(data.email).toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw problem(400, 'Enter a valid email address.');
    }
    const target = randomUUID();
    let subject;
    try {
        await change(actor, async tx => {
            const [existing] = await tx.all('SELECT staff_ref FROM srca.staff_accounts WHERE lower(email) = ?', [email]);
            if (existing) throw problem(409, 'This email already has a staff record. Select it to resend an invitation.');
            const result = await send(new AdminCreateUserCommand({
                UserPoolId: poolId, Username: email, MessageAction: 'SUPPRESS',
                UserAttributes: [{ Name: 'email', Value: email }],
            }));
            subject = result.User?.Attributes?.find(attribute => attribute.Name === 'sub')?.Value;
            if (!subject) throw problem(502, 'Cognito did not return a user ID. Check Cognito before retrying.');
            await tx.run(
                `INSERT INTO srca.staff_accounts (staff_ref, auth_subject, email, first_name, last_name,
                    role_code, account_status, field_app_access) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
                [target, subject, email, values.firstName, values.lastName, values.role, values.fieldAccess]
            );
            await audit(tx, actor, 'staff_invite_created', target);
        });
    } catch (error) {
        if (subject) {
            console.error('Staff invitation link was not confirmed', error.code || error.name);
            throw problem(502, 'Cognito created the identity but the staff link could not be confirmed. Ask an AWS admin to reconcile the account before retrying.');
        }
        if (error.name === 'UsernameExistsException' || error.name === 'AliasExistsException') {
            throw problem(409, 'This identity already exists in Cognito. Ask an AWS admin to verify and link it.');
        }
        throw error;
    }
    try {
        await deliver(email, subject);
        return { username: target, invited: true };
    } catch (error) {
        console.error('Cognito staff invitation delivery failed', error.name);
        return { username: target, invited: false };
    }
}

module.exports = { list, update, invite };
