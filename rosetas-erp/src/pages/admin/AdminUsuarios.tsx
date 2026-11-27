import { FormEvent, useRef, useState } from 'react';
import { firebaseAtivo } from '../../firebase';
import { api, msgErro } from '../../api';
import { useLoad } from '../../hooks';
import { Perfil, Usuario } from '../../types';

const PERFIS: Perfil[] = ['FUNCIONARIA', 'ADMIN'];

export default function AdminUsuarios() {
  const { data, error, loading, reload } = useLoad(() => api<Usuario[]>('/api/admin/usuarios'), []);
  const [msg, setMsg] = useState<string | null>(null);

  const dialogo = useRef<HTMLDialogElement>(null);
  const [alvo, setAlvo] = useState<Usuario | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);
  const [excluido, setExcluido] = useState<string | null>(null);

  function confirmar(u: Usuario) {
    setAlvo(u);
    setErroExclusao(null);
    setExcluido(null);
    dialogo.current?.showModal();
  }

  async function excluir() {
    if (!alvo || excluindo) return;
    setExcluindo(true);
    setErroExclusao(null);
    try {
      await api(`/api/admin/usuarios/${encodeURIComponent(alvo.id)}`, { method: 'DELETE' });
      setExcluido(alvo.id);
      setSucesso(false);
      dialogo.current?.close();
      reload();
    } catch (e) {
      setErroExclusao(msgErro(e));
    } finally {
      setExcluindo(false);
    }
  }

  async function patch(id: string, campo: 'perfil' | 'ativo', body: object) {
    setMsg(null);
    try {
      await api(`/api/admin/usuarios/${id}/${campo}`, { method: 'PATCH', body });
      reload();
    } catch (e) {
      setMsg(msgErro(e));
    }
  }

  const [form, setForm] = useState({ senha: '', nome: '', email: '', telefone: '', perfil: 'FUNCIONARIA' as Perfil });

  const [criando, setCriando] = useState(false);
  const [sucesso, setSucesso] = useState(false);

  async function criar(e: FormEvent) {
    e.preventDefault();
    if (criando) return;
    setCriando(true);
    setSucesso(false);
    setMsg(null);
    try {
      await api('/api/admin/usuarios', { method: 'POST', body: { ...form, telefone: form.telefone || null } });
      setSucesso(true);
      setForm({ senha: '', nome: '', email: '', telefone: '', perfil: 'FUNCIONARIA' });
      reload();
    } catch (err) {
      setMsg(msgErro(err));
    } finally {
      setCriando(false);
    }
  }

  return (
    <>
      <h2>Equipe</h2>
      <p className="muted">A conta ROOT não pode ser alterada. Clientes não têm conta: só a equipe acessa este sistema.</p>
      <form className="painel" onSubmit={criar}>
        <h3>Novo membro da equipe</h3>
        <div className="linha">
          <input required placeholder="Nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <input required type="email" placeholder="E-mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input placeholder="Telefone (opcional)" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} />
        </div>
        <div className="linha">
          <input required type="password" minLength={8} maxLength={128} autoComplete="new-password" placeholder="Senha inicial (mín. 8 caracteres)" value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} />
          <select value={form.perfil} onChange={(e) => setForm({ ...form, perfil: e.target.value as Perfil })}>
            {PERFIS.map((p) => <option key={p}>{p}</option>)}
          </select>
          <button className="btn" disabled={criando}>{criando ? 'Criando…' : 'Criar'}</button>
        </div>
        <small className="muted">A conta de acesso é criada automaticamente. No modo desenvolvimento, a senha não é utilizada.</small>
      </form>
      {sucesso && <p role="status">Usuário cadastrado com sucesso.</p>}
      {excluido && <p role="status">Usuário excluído com sucesso.</p>}
      <dialog ref={dialogo} className="dialogo-exclusao" aria-labelledby="titulo-exclusao"
        onCancel={(e) => { if (excluindo) e.preventDefault(); }} onClose={() => setAlvo(null)}>
        <h3 id="titulo-exclusao">Confirmar exclusão</h3>
        <p>Deseja excluir <strong>{alvo?.nome}</strong> ({alvo?.perfil})?</p>
        <p>O acesso ao ERP será removido. Esta ação não pode ser desfeita.</p>
        {erroExclusao && <p className="erro" role="alert">{erroExclusao}</p>}
        <div className="linha direita">
          <button type="button" className="btn secundario" autoFocus disabled={excluindo} onClick={() => dialogo.current?.close()}>Cancelar</button>
          <button type="button" className="btn perigo" disabled={excluindo} onClick={excluir}>{excluindo ? 'Excluindo…' : 'Confirmar exclusão'}</button>
        </div>
      </dialog>
      {msg && <p className="erro">{msg}</p>}
      {loading && <p className="muted">Carregando…</p>}
      {error && <p className="erro">{error}</p>}
      {data && (
        <table className="tabela">
          <thead>
            <tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Ativo</th><th>Ações</th></tr>
          </thead>
          <tbody>
            {data.filter((u) => u.id !== excluido).map((u) => (
              <tr key={u.id} className={u.ativo ? '' : 'inativo'}>
                <td>{u.nome}{!firebaseAtivo && <small className="muted"> — {u.id}</small>}</td>
                <td>{u.email}</td>
                <td>
                  {u.perfil === 'ROOT' ? (
                    <strong>ROOT</strong>
                  ) : (
                    <select value={u.perfil} onChange={(e) => patch(u.id, 'perfil', { perfil: e.target.value })}>
                      {PERFIS.map((p) => <option key={p}>{p}</option>)}
                    </select>
                  )}
                </td>
                <td>
                  <input
                    type="checkbox"
                    checked={u.ativo}
                    disabled={u.perfil === 'ROOT'}
                    onChange={(e) => patch(u.id, 'ativo', { ativo: e.target.checked })}
                    aria-label="Ativo"
                  />
                </td>
                <td>{u.perfil !== 'ROOT' && <button type="button" className="btn pequeno perigo" onClick={() => confirmar(u)}>Excluir</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
