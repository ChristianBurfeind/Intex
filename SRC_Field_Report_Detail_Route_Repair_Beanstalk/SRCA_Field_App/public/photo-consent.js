// Validate per-photo adult or guardian consent and no-people declarations while retaining legacy
// report compatibility.
/*
 * Shared consent format for the offline form and the server.
 * Version 4 distinguishes an adult's own consent, a guardian's consent for
 * a minor, and an explicit staff declaration that nobody is in the photo.
 * Earlier queued reports retain their original wire format and hash.
 */
(function(root) {
    'use strict';
    const policyVersion = 'draft-2026-12-03';
    const maxEntries = 30;
    const maxNameLength = 200;
    const validName = value => typeof value === 'string' &&
        value.trim().length > 0 && value.length <= maxNameLength;
    // Check the timestamp format before accepting consent evidence.
    function validTimestamp(value) {
        return typeof value === 'string' && Number.isFinite(Date.parse(value));
    }
    // Check the supported photo data format before submission.
    function validPhotoData(value) {
        return typeof value === 'string' && value.length <= 600000 &&
            /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);
    }
    // Reject incomplete or contradictory consent rather than silently inventing it.
    function validate(photo, reportVersion) {
        if (!photo || !validPhotoData(photo.data) || photo.confirmed !== true ||
            !validTimestamp(photo.consentAt))
            return false;
        if (reportVersion !== 4) {
            // Maintain the existing self-consent format for versions 1–3 and legacy records.
            return typeof photo.consent === 'string' && photo.consent.trim().length > 0 &&
                photo.consent.length <= 1000;
        }
        if (photo.policyVersion !== policyVersion || !Array.isArray(photo.consentEntries)) {
            return false;
        }
        if (photo.consentMode === 'no-people')
            return photo.consentEntries.length === 0;
        if (photo.consentMode !== 'people' || photo.consentEntries.length < 1 ||
            photo.consentEntries.length > maxEntries)
            return false;
        // Each named adult consents for themselves; each minor has a separate guardian.
        return photo.consentEntries.every(entry => {
            if (!entry || !validName(entry.person))
                return false;
            if (entry.role === 'self')
                return entry.guardian === '';
            return entry.role === 'guardian' && validName(entry.guardian);
        });
    }
    // Only real consent records are inserted into asset_consents. An empty list
    // is intentional for no-people photos, not a fictitious consenting person.
    function consentRows(photo, reportVersion) {
        if (!validate(photo, reportVersion))
            throw new Error('Invalid photo consent');
        if (reportVersion !== 4) {
            return photo.consent.split('\n').map(name => name.trim()).filter(Boolean)
                .map(name => ({ person: name, giver: name, role: 'self' }));
        }
        return photo.consentEntries.map(entry => ({
            person: entry.person.trim(),
            giver: entry.role === 'guardian' ? entry.guardian.trim() : entry.person.trim(),
            role: entry.role
        }));
    }
    function newPhoto(data) {
        return {
            data,
            consentMode: 'people',
            consentEntries: [{ person: '', role: 'self', guardian: '' }],
            confirmed: false,
            consentAt: null,
            policyVersion
        };
    }
    // Serialize only active fields. Toggling the exemption can keep draft names
    // in the form, but never saves those names when the exemption is selected.
    function forSubmission(photo) {
        return {
            data: photo.data,
            consentMode: photo.consentMode,
            consentEntries: photo.consentMode === 'no-people' ? [] :
                photo.consentEntries.map(entry => ({
                    person: entry.person.trim(),
                    role: entry.role,
                    guardian: entry.role === 'guardian' ? entry.guardian.trim() : ''
                })),
            confirmed: photo.confirmed,
            consentAt: photo.consentAt,
            policyVersion: photo.policyVersion
        };
    }
    const api = { policyVersion, maxEntries, maxNameLength, validate, consentRows, newPhoto, forSubmission };
    if (typeof module !== 'undefined')
        module.exports = api;
    else
        root.PhotoConsent = api;
})(globalThis);
