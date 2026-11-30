const AUTH_URL = `http://${window.location.hostname}:3000`;

const form = document.getElementById("authForm");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const message = document.getElementById("message");
const submitButton = document.getElementById("submitButton");
const loginTab = document.getElementById("loginTab");
const registerTab = document.getElementById("registerTab");

let mode = "login";

function setMode(nextMode) {
    mode = nextMode;
    const registering = mode === "register";

    loginTab.classList.toggle("active", !registering);
    registerTab.classList.toggle("active", registering);
    submitButton.innerText = registering ? "Create account" : "Log in";
    passwordInput.autocomplete = registering ? "new-password" : "current-password";
    message.innerText = "";
}

loginTab.addEventListener("click", () => setMode("login"));
registerTab.addEventListener("click", () => setMode("register"));

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    message.innerText = "";
    submitButton.disabled = true;

    try {
        const response = await fetch(`${AUTH_URL}/${mode}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                username: usernameInput.value.trim(),
                password: passwordInput.value
            })
        });

        const data = await response.json();

        if (!response.ok) {
            message.innerText = data.error || "Unable to continue.";
            return;
        }

        localStorage.setItem("authToken", data.token);
        window.location.href = "/";
    } catch {
        message.innerText = "Unable to connect to the authentication server.";
    } finally {
        submitButton.disabled = false;
    }
});
