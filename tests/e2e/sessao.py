"""Login de teste no GK Studio: grava no navegador a sessão que o Supabase Auth gravaria depois do link mágico.
A ponte de teste lê o "sub" do token e roda as consultas como esse usuário (RLS valendo)."""
import base64, json, time

USERS = {
    "kaique": ("aaaaaaaa-0000-4000-8000-000000000001", "kaique@gk.teste"),   # responsável (owner)
    "ana": ("aaaaaaaa-0000-4000-8000-000000000002", "ana@gk.teste"),         # equipe (operator)
    "visitante": ("aaaaaaaa-0000-4000-8000-000000000009", "visitante@teste.com"),  # logado, fora da equipe
}

def _b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()

def token(who):
    uid, email = USERS[who]
    return f"{_b64({'alg': 'HS256', 'typ': 'JWT'})}.{_b64({'sub': uid, 'role': 'authenticated', 'email': email, 'aud': 'authenticated', 'exp': 4102444800})}.teste"

def login(context, who):
    uid, email = USERS[who]
    sess = {"access_token": token(who), "refresh_token": "teste", "token_type": "bearer", "expires_in": 3600 * 24 * 365,
            "expires_at": 4102444800, "user": {"id": uid, "email": email, "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}}}
    context.add_init_script(f"localStorage.setItem('sb-localhost-auth-token', {json.dumps(json.dumps(sess))});")
