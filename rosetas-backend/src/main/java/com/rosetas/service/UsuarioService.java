package com.rosetas.service;

import com.rosetas.domain.Perfil;
import com.rosetas.domain.Usuario;
import com.rosetas.repository.UsuarioRepository;
import com.rosetas.security.AuthUser;
import com.rosetas.web.ApiException;
import com.rosetas.web.Dtos.CriarUsuarioReq;
import com.rosetas.web.Dtos.UsuarioResp;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;
import java.util.Locale;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.UserRecord;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.slf4j.LoggerFactory;

/** Usuários são apenas a equipe (FUNCIONARIA, ADMIN, ROOT). */
@Service
public class UsuarioService {

    private final UsuarioRepository usuarios;

    private final String mode;

    public UsuarioService(UsuarioRepository usuarios, @Value("${app.security.mode}") String mode) {
        this.usuarios = usuarios;
        this.mode = mode;
    }

    @Transactional(readOnly = true)
    public UsuarioResp me(AuthUser auth) {
        return usuarios.findById(auth.uid()).map(UsuarioResp::from)
                .orElseThrow(() -> ApiException.notFound("Usuário não cadastrado na equipe"));
    }

    // ---------- painel root (RF07) ----------

    @Transactional(readOnly = true)
    public List<UsuarioResp> listar() {
        return usuarios.findAllByOrderByNome().stream().map(UsuarioResp::from).toList();
    }

    /** Cria a identidade automaticamente; o UID nunca é informado pelo operador. */
    @Transactional
    public UsuarioResp criar(CriarUsuarioReq req) {
        if (req.perfil() == Perfil.ROOT) {
            throw ApiException.badRequest("O perfil ROOT não pode ser atribuído");
        }
        String email = req.email().trim().toLowerCase(Locale.ROOT);
        if (usuarios.existsByEmailIgnoreCase(email)) {
            throw ApiException.conflict("Já existe um usuário com este e-mail");
        }
        String uid;
        if ("dev".equals(mode)) {
            uid = "dev-" + UUID.randomUUID();
        } else {
            FirebaseAuth firebase = FirebaseAuth.getInstance();
            try {
                uid = firebase.createUser(new UserRecord.CreateRequest()
                        .setEmail(email).setPassword(req.senha())
                        .setDisplayName(req.nome().trim())).getUid();
            } catch (FirebaseAuthException e) {
                if ("EMAIL_ALREADY_EXISTS".equals(String.valueOf(e.getAuthErrorCode()))) {
                    throw ApiException.conflict("Este e-mail já possui uma conta no Firebase. Use outro e-mail ou solicite a vinculação à equipe técnica.");
                }
                throw new ApiException(org.springframework.http.HttpStatus.BAD_GATEWAY,
                        "Não foi possível criar a conta de acesso. Verifique os dados e tente novamente.");
            }
            final String criado = uid;
            // Compensação se a gravação no PostgreSQL falhar, inclusive no commit.
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        try { firebase.deleteUser(criado); }
                        catch (FirebaseAuthException e) {
                            LoggerFactory.getLogger(UsuarioService.class).warn("Falha ao remover conta Firebase após rollback: {}", criado);
                        }
                    }
                }
            });
        }
        Usuario u = new Usuario();
        u.setId(uid);
        u.setNome(req.nome().trim());
        u.setEmail(email);
        u.setTelefone(req.telefone());
        u.setPerfil(req.perfil());
        u.setAtivo(true);
        return UsuarioResp.from(usuarios.saveAndFlush(u));
    }

    @Transactional
    public UsuarioResp alterarPerfil(String id, Perfil perfil) {
        Usuario u = alteravel(id);
        if (perfil == Perfil.ROOT) {
            throw ApiException.badRequest("O perfil ROOT não pode ser atribuído");
        }
        u.setPerfil(perfil);
        return UsuarioResp.from(u);
    }

    @Transactional
    public UsuarioResp alterarAtivo(String id, boolean ativo) {
        Usuario u = alteravel(id);
        u.setAtivo(ativo);
        return UsuarioResp.from(u);
    }

    /** Remove a conta da equipe; ROOT permanece protegido. */
    @Transactional
    public void excluir(String id) {
        Usuario u = alteravel(id);
        usuarios.delete(u);
        usuarios.flush(); // Verifica restrições do banco antes de remover a identidade.
        if (!"dev".equals(mode)) {
            try {
                FirebaseAuth.getInstance().deleteUser(id);
            } catch (FirebaseAuthException e) {
                // Uma identidade já removida não impede a limpeza do cadastro local.
                if (!"USER_NOT_FOUND".equals(String.valueOf(e.getAuthErrorCode()))) {
                    throw new ApiException(org.springframework.http.HttpStatus.BAD_GATEWAY,
                            "Não foi possível excluir a conta de acesso. Tente novamente.");
                }
            }
        }
    }

    private Usuario alteravel(String id) {
        Usuario u = usuarios.findById(id).orElseThrow(() -> ApiException.notFound("Usuário não encontrado"));
        if (u.getPerfil() == Perfil.ROOT) {
            throw ApiException.forbidden("A conta ROOT não pode ser alterada");
        }
        return u;
    }
}
