const API_BASE_URL = "https://ms-computer-production-a3b81140.up.railway.app/api";

document.getElementById("admin-login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = document.getElementById("admin-login-username").value.trim();
    const password = document.getElementById("admin-login-password").value;
    const errorBox = document.getElementById("admin-login-error");
    const errorMessage = document.getElementById("admin-login-error-message");
    const button = event.currentTarget.querySelector("button");

    errorBox.style.display = "none";
    button.disabled = true;
    try {
        const response = await fetch(`${API_BASE_URL}/admin/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password })
        });
        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.message || "Administrator login failed");
        }
        localStorage.setItem("adminToken", data.token);
        localStorage.setItem("adminSession", JSON.stringify(data.admin));
        window.location.href = "admin.html";
    } catch (err) {
        errorMessage.textContent = err.message;
        errorBox.style.display = "flex";
    } finally {
        button.disabled = false;
    }
});
