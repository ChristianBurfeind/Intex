// Handle the local staff sign-in form.
const signIn = document.querySelector('#sign-in');
const feedback = document.querySelector('#login-feedback');
signIn.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = signIn.querySelector('button');
    button.disabled = true;
    feedback.textContent = '';
    try {
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.fromEntries(new FormData(signIn)))
        });
        const data = await response.json();
        if (!response.ok)
            throw new Error(data.error);
        location.assign('/admin?view=inquiries');
    }
    catch (error) {
        feedback.textContent = error.message;
    }
    finally {
        button.disabled = false;
    }
});
