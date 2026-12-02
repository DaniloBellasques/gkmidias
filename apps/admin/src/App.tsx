import { useEffect, useState } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import "./admin.css";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabase = url && anon ? createClient(url, anon) : null;

/**
 * GK Admin — Fase 3: acesso da equipe.
 * Login por link mágico (Supabase Auth) + verificação de cadastro na equipe (função is_staff).
 * Os módulos (agenda, pedidos, financeiro…) entram na Fase 4.
 */
export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [isStaff, setIsStaff] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session) return setIsStaff(null);
    void supabase.rpc("is_staff").then(({ data }) => setIsStaff(data === true));
  }, [session]);

  if (!supabase) return <Shell><p className="notice">Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY para acessar o painel.</p></Shell>;

  if (!session)
    return (
      <Shell>
        <form
          className="login"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin } });
            if (error) setError("Não foi possível enviar o link. Confira se o e-mail é da equipe.");
            else setSent(true);
          }}
        >
          <h1>Entrar no GK Admin</h1>
          {sent ? (
            <p>Enviamos um link de acesso para {email}. Abra no mesmo aparelho.</p>
          ) : (
            <>
              <label>
                E-mail da equipe
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </label>
              <button type="submit">Enviar link de acesso</button>
              {error && <p className="error">{error}</p>}
            </>
          )}
        </form>
      </Shell>
    );

  if (isStaff === false)
    return (
      <Shell>
        <p className="notice">Este acesso não está cadastrado na equipe da GK. Peça ao responsável para liberar.</p>
        <button onClick={() => void supabase.auth.signOut()}>Sair</button>
      </Shell>
    );

  return (
    <Shell>
      <h1>GK Admin</h1>
      <p>Acesso confirmado. Os módulos do painel entram na próxima fase.</p>
      <button onClick={() => void supabase.auth.signOut()}>Sair</button>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="shell">
      <p className="brand"><strong>GK</strong> Admin</p>
      {children}
    </main>
  );
}
