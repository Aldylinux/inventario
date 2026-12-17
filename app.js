// ==========================================
// 0. CONFIGURACIÓN DE FIREBASE Y LICENCIAS
// ==========================================
const firebaseConfig = {
    apiKey: "AIzaSyDigH5bek7t9MhPT1zMwPx-TUj9yoKF_iE",
    authDomain: "inventario-premium-b1e0f.firebaseapp.com",
    databaseURL: "https://inventario-premium-b1e0f-default-rtdb.firebaseio.com",
    projectId: "inventario-premium-b1e0f",
    storageBucket: "inventario-premium-b1e0f.firebasestorage.app",
    messagingSenderId: "737134249664",
    appId: "1:737134249664:web:0f3cf6303e799af76b4f25"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.database();

const SUPERADMIN_EMAIL = "aldivierrivera2020@gmail.com";
const WHATSAPP_SOPORTE = "573027364763";
const LLAVE_BREB = "0091258508";
const PRECIO_BASE_MENSUAL = 35000;
const HORAS_PRUEBA = 12;

let usuarioActual = null;
let serverTimeOffset = 0;
let listenersActivos = [];
let intervaloLicencia = null;
let alertaVencimientoMostrada = false;
let uidEditandoPrecio = null;

// Sincronizar con el reloj oficial del servidor Firebase (anti-manipulación)
db.ref(".info/serverTimeOffset").on("value", (snap) => {
    serverTimeOffset = snap.val() || 0;
});
const obtenerTiempoServidor = () => Date.now() + serverTimeOffset;

// ==========================================
// 1. ALERTAS, CONFIRMACIONES Y FORMATOS
// ==========================================
window.mostrarAlerta = function(titulo, mensaje, tipo = 'error') {
    const modal = document.getElementById('custom-alert');
    const icon = document.getElementById('alert-icon');

    document.getElementById('alert-title').innerText = titulo;
    document.getElementById('alert-message').innerText = mensaje;

    if (tipo === 'error') {
        icon.innerHTML = '<i class="fas fa-times-circle"></i>';
        icon.style.color = '#dc3545';
        document.getElementById('alert-title').style.color = '#dc3545';
    } else if (tipo === 'warning') {
        icon.innerHTML = '<i class="fas fa-exclamation-triangle"></i>';
        icon.style.color = 'var(--primary-orange)';
        document.getElementById('alert-title').style.color = 'var(--primary-orange)';
    } else if (tipo === 'success') {
        icon.innerHTML = '<i class="fas fa-check-circle"></i>';
        icon.style.color = '#28a745';
        document.getElementById('alert-title').style.color = '#28a745';
    }

    modal.style.display = 'block';
};

window.cerrarAlerta = function() {
    document.getElementById('custom-alert').style.display = 'none';
};

window.mostrarConfirmacion = function(titulo, mensaje, callbackAccept) {
    const modal = document.getElementById('custom-confirm');
    document.getElementById('confirm-title').innerText = titulo;
    document.getElementById('confirm-message').innerText = mensaje;

    const btnAccept = document.getElementById('btn-confirm-accept');
    const btnCancel = document.getElementById('btn-confirm-cancel');

    btnAccept.onclick = function() {
        modal.style.display = 'none';
        callbackAccept();
    };
    btnCancel.onclick = function() {
        modal.style.display = 'none';
    };

    modal.style.display = 'block';
};

window.formatearMoneda = function(input) {
    let valor = input.value.replace(/\D/g, '');
    if (valor === '') { input.value = ''; return; }
    input.value = new Intl.NumberFormat('es-CO').format(valor);
};

const limpiarNumero = (texto) => parseInt(String(texto || '').replace(/\./g, '')) || 0;
const limpiarFecha = (fecha) => fecha ? String(fecha).split('T')[0] : '';
const formatCOP = (num) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(num || 0);

// ==========================================
// 2. PWA, MENÚS Y NAVEGACIÓN
// ==========================================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(err => console.log(err)));
}

let eventoInstalacion = null;
const installBanner = document.getElementById('install-banner');
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    eventoInstalacion = e;
    if (installBanner) installBanner.style.display = 'flex';
});

const btnInstalar = document.getElementById('btn-instalar');
if (btnInstalar) {
    btnInstalar.addEventListener('click', async () => {
        installBanner.style.display = 'none';
        if (eventoInstalacion) {
            eventoInstalacion.prompt();
            await eventoInstalacion.userChoice;
            eventoInstalacion = null;
        }
    });
}
const btnCerrarBanner = document.getElementById('btn-cerrar-banner');
if (btnCerrarBanner) btnCerrarBanner.addEventListener('click', () => installBanner.style.display = 'none');

const menuToggle = document.getElementById('menu-toggle');
const sidebar = document.querySelector('.sidebar');
const overlay = document.getElementById('mobile-overlay');

function toggleMenu() {
    sidebar.classList.toggle('open');
    overlay.classList.toggle('active');
}
if (menuToggle) menuToggle.addEventListener('click', toggleMenu);
if (overlay) overlay.addEventListener('click', toggleMenu);

window.showTab = function(tabId, boton) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
    const target = document.getElementById(tabId);
    if (target) target.classList.add('active');

    if (boton) {
        boton.classList.add('active');
    } else {
        const btnActivo = document.querySelector(`.nav-btn[onclick*="'${tabId}'"]`);
        if (btnActivo) btnActivo.classList.add('active');
    }
    if (sidebar && sidebar.classList.contains('open')) toggleMenu();
    if (tabId === 'superadmin') cargarPanelSuperAdmin();
};

// ==========================================
// 3. ESTADO GLOBAL DEL NEGOCIO
// ==========================================
const CONFIG_DEFAULT = {
    nombre: "Inventario Premium",
    nit: "Sin configurar",
    direccion: "Configura tu dirección en Mi Negocio",
    ciudad: "Colombia",
    telefono: "---",
    garantia: "Garantía 1 año por defectos de fábrica. NO CUBRE: Golpes, humedad, display roto o mala manipulación. Presentar caja original y factura. Registrar IMEI en 20 días hábiles.",
    logoBase64: "",
    vendedores: ["Vendedor Principal"]
};

let inventario = [];
let ventas = [];
let registroHistorico = [];
let facturas = [];
let configNegocio = { ...CONFIG_DEFAULT };
let licenciaActual = null;
let equipoEncontrado = null;
let equipoVendidoEncontrado = null;

// ==========================================
// 4. AUTENTICACIÓN, RECUPERACIÓN Y LICENCIAS
// ==========================================
const togglePassBtn = document.getElementById('toggle-password');
if (togglePassBtn) {
    togglePassBtn.addEventListener('click', () => {
        const inputPass = document.getElementById('login-password');
        const esPass = inputPass.type === 'password';
        inputPass.type = esPass ? 'text' : 'password';
        togglePassBtn.innerHTML = esPass ? '<i class="fas fa-eye-slash"></i>' : '<i class="fas fa-eye"></i>';
    });
}

document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const pass = document.getElementById('login-password').value;
    const btn = document.getElementById('btn-login');

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Validando...';

    try {
        await auth.signInWithEmailAndPassword(email, pass);
    } catch (error) {
        let msg = "Correo o contraseña incorrectos. Verifica tus datos.";
        if (error.code === 'auth/user-disabled') msg = "Esta cuenta ha sido deshabilitada por el administrador.";
        if (error.code === 'auth/too-many-requests') msg = "Demasiados intentos fallidos. Espera unos minutos o recupera tu contraseña.";
        mostrarAlerta('Error de Acceso', msg, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-sign-in-alt"></i> Iniciar Sesión';
    }
});

// Modal Recuperar Contraseña
document.getElementById('btn-forgot-password').addEventListener('click', () => {
    const emailLogin = document.getElementById('login-email').value.trim();
    document.getElementById('reset-email').value = emailLogin;
    document.getElementById('reset-modal').style.display = 'block';
});

window.cerrarResetModal = function() {
    document.getElementById('reset-modal').style.display = 'none';
};

document.getElementById('btn-send-reset').addEventListener('click', async () => {
    const email = document.getElementById('reset-email').value.trim();
    if (!email) {
        mostrarAlerta('Correo requerido', 'Escribe tu correo electrónico para enviarte el enlace.', 'warning');
        return;
    }
    const btn = document.getElementById('btn-send-reset');
    btn.disabled = true;
    btn.innerText = "Enviando...";

    try {
        await auth.sendPasswordResetEmail(email);
        cerrarResetModal();
        mostrarAlerta('Correo Enviado', `Hemos enviado un enlace de recuperación a ${email}. Revisa tu bandeja de entrada o carpeta de Spam.`, 'success');
    } catch (error) {
        let msg = "No se pudo enviar el correo. Verifica que esté bien escrito.";
        if (error.code === 'auth/user-not-found') msg = "No existe ninguna cuenta registrada con ese correo.";
        mostrarAlerta('Error', msg, 'error');
    } finally {
        btn.disabled = false;
        btn.innerText = "Enviar Enlace";
    }
});

window.copiarLlaveBreB = function() {
    navigator.clipboard.writeText(LLAVE_BREB).then(() => {
        mostrarAlerta('Llave Copiada', `Llave Bre-B ${LLAVE_BREB} copiada al portapapeles.`, 'success');
    }).catch(() => {});
};

document.getElementById('btn-copy-breb').addEventListener('click', copiarLlaveBreB);

document.getElementById('btn-recheck-license').addEventListener('click', () => {
    if (usuarioActual) validarYMostrarEstadoLicencia(licenciaActual);
});

document.getElementById('btn-billing-logout').addEventListener('click', () => cerrarSesion());

const obtenerPrecioLicencia = (lic) => {
    if (lic && lic.precio !== undefined && lic.precio !== null && !isNaN(Number(lic.precio))) {
        return Number(lic.precio);
    }
    return PRECIO_BASE_MENSUAL;
};

window.abrirModalPagoAnticipado = function() {
    const precio = obtenerPrecioLicencia(licenciaActual);
    document.getElementById('early-price-display').innerText = formatCOP(precio);
    const msgWA = encodeURIComponent(
        `Hola, adjunto el comprobante de renovación anticipada (${formatCOP(precio)}) de Inventario Premium.\nNegocio: ${configNegocio.nombre}\nCorreo: ${usuarioActual ? usuarioActual.email : ''}`
    );
    document.getElementById('early-whatsapp-btn').href = `https://wa.me/${WHATSAPP_SOPORTE}?text=${msgWA}`;
    document.getElementById('modal-pago-anticipado').style.display = 'block';
};

window.cerrarModalPagoAnticipado = function() {
    document.getElementById('modal-pago-anticipado').style.display = 'none';
};

window.cerrarSesion = function() {
    desconectarListeners();
    alertaVencimientoMostrada = false;
    auth.signOut();
};

function desconectarListeners() {
    listenersActivos.forEach(ref => ref.off());
    listenersActivos = [];
    if (intervaloLicencia) {
        clearInterval(intervaloLicencia);
        intervaloLicencia = null;
    }
}

// Observador de sesión Firebase Auth
auth.onAuthStateChanged(async (user) => {
    desconectarListeners();
    alertaVencimientoMostrada = false;
    document.getElementById('loading-screen').style.display = 'none';

    if (!user) {
        usuarioActual = null;
        document.getElementById('app-container').style.display = 'none';
        document.getElementById('billing-lock-screen').style.display = 'none';
        document.getElementById('login-screen').style.display = 'flex';
        return;
    }

    usuarioActual = user;
    document.getElementById('login-screen').style.display = 'none';

    const esSuperAdmin = (user.email || '').toLowerCase() === SUPERADMIN_EMAIL.toLowerCase();
    document.getElementById('nav-superadmin').style.display = esSuperAdmin ? 'flex' : 'none';

    // 1. Escuchar Licencia en Tiempo Real
    const refLicencia = db.ref(`usuarios/${user.uid}/licencia`);
    listenersActivos.push(refLicencia);

    refLicencia.on('value', async (snap) => {
        const lic = snap.val();

        // Primer ingreso de usuario nuevo: 12 horas de prueba automática
        if (!lic && !esSuperAdmin) {
            const ahora = obtenerTiempoServidor();
            const nuevaLic = {
                correo: user.email,
                estado: 'prueba',
                precio: PRECIO_BASE_MENSUAL,
                creadoEn: ahora,
                venceEn: ahora + (HORAS_PRUEBA * 60 * 60 * 1000)
            };
            try {
                await refLicencia.set(nuevaLic);
            } catch (e) {
                console.log("Error inicializando prueba:", e);
            }
            return;
        }

        licenciaActual = lic;
        validarYMostrarEstadoLicencia(lic);
    });

    // Verificar vigencia cada 30 segundos para bloquear al instante si vence con la app abierta
    intervaloLicencia = setInterval(() => {
        if (usuarioActual && licenciaActual) {
            validarYMostrarEstadoLicencia(licenciaActual);
        }
    }, 30000);

    // 2. Conectar datos del negocio en Tiempo Real
    conectarDatosUsuario(user.uid);
});

function validarYMostrarEstadoLicencia(lic) {
    if (!usuarioActual) return;
    const esSuperAdmin = (usuarioActual.email || '').toLowerCase() === SUPERADMIN_EMAIL.toLowerCase();
    const badge = document.getElementById('license-badge');
    const bannerAviso = document.getElementById('expiry-warning-banner');

    if (esSuperAdmin) {
        badge.innerText = "👑 SuperAdmin";
        badge.className = "license-pill";
        if (bannerAviso) bannerAviso.style.display = 'none';
        document.getElementById('billing-lock-screen').style.display = 'none';
        document.getElementById('app-container').style.display = 'flex';
        return;
    }

    const ahora = obtenerTiempoServidor();
    const venceEn = lic && lic.venceEn ? Number(lic.venceEn) : 0;
    const msRestantes = venceEn - ahora;
    const suspendida = lic && lic.estado === 'suspendida';
    const precioLicencia = obtenerPrecioLicencia(lic);

    // BLOQUEO TOTAL CUANDO VENCE (12h de prueba terminadas, mes vencido o suspendida)
    if (suspendida || msRestantes <= 0) {
        document.getElementById('app-container').style.display = 'none';
        document.getElementById('modal-pago-anticipado').style.display = 'none';
        document.getElementById('billing-lock-screen').style.display = 'flex';
        document.getElementById('billing-user-email').innerText = usuarioActual.email;
        document.getElementById('billing-price-display').innerText = formatCOP(precioLicencia);

        const eraPrueba = lic && lic.estado === 'prueba';
        document.getElementById('billing-badge-text').innerHTML = eraPrueba
            ? '<i class="fas fa-clock"></i> PRUEBA FINALIZADA'
            : '<i class="fas fa-lock"></i> LICENCIA VENCIDA';
        document.getElementById('billing-lock-title').innerText = eraPrueba
            ? 'Activa tu Inventario Premium'
            : 'Renueva tu Inventario Premium';
        document.getElementById('billing-lock-desc').innerText = eraPrueba
            ? 'Tus 12 horas de prueba han terminado. Todo el inventario que montaste quedó guardado y se desbloqueará al instante al activar tu mes.'
            : 'Tu periodo de acceso ha finalizado. Tus datos están 100% seguros y se reactivarán al instante tras confirmar tu pago.';

        const msgWA = encodeURIComponent(
            `Hola, adjunto el comprobante de pago mensual (${formatCOP(precioLicencia)}) de Inventario Premium.\nNegocio: ${configNegocio.nombre}\nCorreo: ${usuarioActual.email}`
        );
        document.getElementById('billing-whatsapp-btn').href = `https://wa.me/${WHATSAPP_SOPORTE}?text=${msgWA}`;
        return;
    }

    // LICENCIA VIGENTE -> MOSTRAR APP
    document.getElementById('billing-lock-screen').style.display = 'none';
    document.getElementById('app-container').style.display = 'flex';

    const horasRestantes = Math.max(1, Math.ceil(msRestantes / (1000 * 60 * 60)));
    const diasRestantes = Math.ceil(msRestantes / (1000 * 60 * 60 * 24));
    const esPrueba = lic && lic.estado === 'prueba';

    if (esPrueba) {
        badge.innerText = `⏳ Prueba (${horasRestantes}h)`;
        badge.className = "license-pill warn";

        // En las últimas 2 horas de prueba mostrar aviso en banner superior
        if (msRestantes <= 2 * 60 * 60 * 1000 && bannerAviso) {
            document.getElementById('expiry-banner-msg').innerHTML =
                `<strong>Tu prueba termina pronto:</strong> quedan aprox. ${horasRestantes} hora(s). Activa tu mes por <strong>${formatCOP(precioLicencia)}</strong> para no perder acceso.`;
            bannerAviso.style.display = 'flex';
        } else if (bannerAviso) {
            bannerAviso.style.display = 'none';
        }
    } else {
        // Licencia activa: faltando 1 día (<= 24 horas) mostrar alerta + banner fijo
        if (msRestantes <= 24 * 60 * 60 * 1000) {
            badge.innerText = `⚠️ Vence en ${horasRestantes}h`;
            badge.className = "license-pill warn";

            if (bannerAviso) {
                document.getElementById('expiry-banner-msg').innerHTML =
                    `<strong>¡Pendientes! Tu licencia vence mañana</strong> (quedan ${horasRestantes}h). Valor de renovación: <strong>${formatCOP(precioLicencia)}</strong>.`;
                bannerAviso.style.display = 'flex';
            }

            if (!alertaVencimientoMostrada) {
                alertaVencimientoMostrada = true;
                mostrarAlerta(
                    'Licencia por Vencer',
                    `¡Pendientes! Tu licencia de Inventario Premium vence en menos de 1 día (${horasRestantes}h).\n\nValor de renovación: ${formatCOP(precioLicencia)} COP.\nPuedes realizar el pago desde el botón "Pagar Ahora" en la parte superior para evitar el bloqueo del sistema.`,
                    'warning'
                );
            }
        } else if (diasRestantes <= 3) {
            badge.innerText = `⚠️ Quedan ${diasRestantes} días`;
            badge.className = "license-pill warn";
            if (bannerAviso) bannerAviso.style.display = 'none';
        } else {
            badge.innerText = `✔ Activa (${diasRestantes} días)`;
            badge.className = "license-pill";
            if (bannerAviso) bannerAviso.style.display = 'none';
        }
    }
}

function conectarDatosUsuario(uid) {
    const baseRef = db.ref(`usuarios/${uid}`);

    const refConfig = baseRef.child('config');
    const refInv = baseRef.child('inventario');
    const refVentas = baseRef.child('ventas');
    const refReg = baseRef.child('registro');
    const refFac = baseRef.child('facturas');

    listenersActivos.push(refConfig, refInv, refVentas, refReg, refFac);

    refConfig.on('value', (snap) => {
        const data = snap.val() || {};
        configNegocio = {
            ...CONFIG_DEFAULT,
            ...data,
            vendedores: Array.isArray(data.vendedores) && data.vendedores.length > 0
                ? data.vendedores
                : [...CONFIG_DEFAULT.vendedores]
        };
        aplicarConfigVisual();
    });

    refInv.on('value', (snap) => {
        const val = snap.val() || {};
        inventario = Object.keys(val).map(k => ({ ...val[k], _key: k })).filter(eq => eq && eq.imei);
        renderizarVistas();
    });

    refVentas.on('value', (snap) => {
        const val = snap.val() || {};
        ventas = Object.keys(val).map(k => ({ ...val[k], _key: k })).filter(v => v && v.imei);
        renderizarVistas();
    });

    refReg.on('value', (snap) => {
        const val = snap.val() || {};
        registroHistorico = Object.keys(val).map(k => ({ ...val[k], _key: k })).filter(r => r && r.imei);
        renderizarVistas();
    });

    refFac.on('value', (snap) => {
        const val = snap.val() || {};
        facturas = Object.keys(val).map(k => ({ ...val[k], _key: k })).filter(f => f && f.cliente_nombre);
        renderizarVistas();
    });
}

// ==========================================
// 5. CONFIGURACIÓN "MI NEGOCIO" Y VENDEDORES
// ==========================================
function aplicarConfigVisual() {
    const nombreMostrar = configNegocio.nombre || "Inventario Premium";
    document.getElementById('sidebar-business-name').innerText = nombreMostrar;
    document.getElementById('mobile-business-name').innerText = nombreMostrar;
    document.title = `${nombreMostrar} - Inventario Premium`;

    const logoSrc = configNegocio.logoBase64 || "logo.png";
    const bgLogoImg = document.getElementById('bg-logo-img');
    if (bgLogoImg) bgLogoImg.src = logoSrc;

    document.getElementById('cfg-nombre').value = configNegocio.nombre || "";
    document.getElementById('cfg-nit').value = configNegocio.nit === "Sin configurar" ? "" : (configNegocio.nit || "");
    document.getElementById('cfg-direccion').value = configNegocio.direccion.includes("Configura tu") ? "" : (configNegocio.direccion || "");
    document.getElementById('cfg-ciudad').value = configNegocio.ciudad || "";
    document.getElementById('cfg-telefono').value = configNegocio.telefono === "---" ? "" : (configNegocio.telefono || "");
    document.getElementById('cfg-garantia').value = configNegocio.garantia || CONFIG_DEFAULT.garantia;
    document.getElementById('cfg-logo-preview').src = logoSrc;

    const selectVendedor = document.getElementById('vendedor_nombre');
    const ulVendedores = document.getElementById('lista-vendedores-config');
    const vendedores = configNegocio.vendedores || ["Vendedor Principal"];

    if (selectVendedor) {
        const selActual = selectVendedor.value;
        selectVendedor.innerHTML = '';
        vendedores.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v;
            opt.textContent = v;
            if (v === selActual) opt.selected = true;
            selectVendedor.appendChild(opt);
        });
    }

    if (ulVendedores) {
        ulVendedores.innerHTML = '';
        vendedores.forEach((v, idx) => {
            ulVendedores.innerHTML += `
                <li>
                    <span><i class="fas fa-user-tie" style="color: var(--primary-orange); margin-right: 8px;"></i>${v}</span>
                    <button type="button" class="btn-del-vendedor" onclick="eliminarVendedor(${idx})" title="Eliminar vendedor">
                        <i class="fas fa-trash"></i>
                    </button>
                </li>`;
        });
    }
}

document.getElementById('cfg-logo-input').addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(ev) {
        const img = new Image();
        img.onload = function() {
            const maxDim = 260;
            let w = img.width;
            let h = img.height;
            if (w > maxDim || h > maxDim) {
                if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
                else { w = Math.round(w * maxDim / h); h = maxDim; }
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);

            configNegocio.logoBase64 = canvas.toDataURL('image/jpeg', 0.78);
            document.getElementById('cfg-logo-preview').src = configNegocio.logoBase64;
        };
        img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
});

document.getElementById('btn-quitar-logo').addEventListener('click', () => {
    configNegocio.logoBase64 = "";
    document.getElementById('cfg-logo-input').value = "";
    document.getElementById('cfg-logo-preview').src = "logo.png";
});

document.getElementById('form-config').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!usuarioActual) return;

    const nuevaConfig = {
        nombre: document.getElementById('cfg-nombre').value.trim() || "Inventario Premium",
        nit: document.getElementById('cfg-nit').value.trim() || "Sin configurar",
        direccion: document.getElementById('cfg-direccion').value.trim() || "Sin dirección",
        ciudad: document.getElementById('cfg-ciudad').value.trim() || "Colombia",
        telefono: document.getElementById('cfg-telefono').value.trim() || "---",
        garantia: document.getElementById('cfg-garantia').value.trim() || CONFIG_DEFAULT.garantia,
        logoBase64: configNegocio.logoBase64 || "",
        vendedores: configNegocio.vendedores || ["Vendedor Principal"],
        correo: usuarioActual.email
    };

    try {
        await db.ref(`usuarios/${usuarioActual.uid}/config`).set(nuevaConfig);
        mostrarAlerta('Configuración Guardada', 'Los datos y el logo de tu negocio ya se aplican a todas tus facturas y tirillas.', 'success');
    } catch (err) {
        mostrarAlerta('Error', 'No se pudo guardar la configuración. Verifica tu conexión.', 'error');
    }
});

document.getElementById('btn-agregar-vendedor').addEventListener('click', async () => {
    if (!usuarioActual) return;
    const input = document.getElementById('nuevo-vendedor-input');
    const nombreV = input.value.trim();
    if (!nombreV) {
        mostrarAlerta('Dato vacío', 'Escribe el nombre del vendedor que deseas agregar.', 'warning');
        return;
    }
    const lista = [...(configNegocio.vendedores || [])];
    if (lista.includes(nombreV)) {
        mostrarAlerta('Duplicado', 'Ese vendedor ya está en la lista.', 'warning');
        return;
    }
    lista.push(nombreV);
    await db.ref(`usuarios/${usuarioActual.uid}/config/vendedores`).set(lista);
    input.value = "";
});

window.eliminarVendedor = function(index) {
    if (!usuarioActual) return;
    const lista = [...(configNegocio.vendedores || [])];
    if (lista.length <= 1) {
        mostrarAlerta('Aviso', 'Debes mantener al menos un vendedor autorizado en la lista.', 'warning');
        return;
    }
    const nombre = lista[index];
    mostrarConfirmacion('Eliminar Vendedor', `¿Deseas quitar a "${nombre}" de la lista de vendedores autorizados?`, async () => {
        lista.splice(index, 1);
        await db.ref(`usuarios/${usuarioActual.uid}/config/vendedores`).set(lista);
    });
};

// ==========================================
// 6. PANEL SUPERADMIN (LICENCIAS Y PRECIOS)
// ==========================================
window.cargarPanelSuperAdmin = async function() {
    if (!usuarioActual || (usuarioActual.email || '').toLowerCase() !== SUPERADMIN_EMAIL.toLowerCase()) return;

    const tbody = document.querySelector('#tabla-superadmin tbody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;">Cargando negocios...</td></tr>';

    try {
        const snap = await db.ref('usuarios').once('value');
        const todos = snap.val() || {};
        const ahora = obtenerTiempoServidor();

        let total = 0, activos = 0, prueba = 0, vencidos = 0;
        tbody.innerHTML = '';

        Object.keys(todos).forEach(uid => {
            const u = todos[uid];
            const lic = u.licencia || {};
            const cfg = u.config || {};
            const correo = lic.correo || cfg.correo || uid;
            if (correo.toLowerCase() === SUPERADMIN_EMAIL.toLowerCase()) return;

            total++;
            const nombreNeg = cfg.nombre || "Sin configurar";
            const precioNeg = obtenerPrecioLicencia(lic);
            const venceEn = lic.venceEn ? Number(lic.venceEn) : 0;
            const msRest = venceEn - ahora;
            const diasRest = Math.ceil(msRest / (1000 * 60 * 60 * 24));
            const horasRest = Math.max(1, Math.ceil(msRest / (1000 * 60 * 60)));
            const suspendida = lic.estado === 'suspendida';

            let estadoBadge = '';
            if (suspendida || msRest <= 0) {
                vencidos++;
                estadoBadge = `<span style="color:#ff4d5e; font-weight:bold;">● ${suspendida ? 'Suspendida' : 'Vencida'}</span>`;
            } else if (lic.estado === 'prueba') {
                prueba++;
                estadoBadge = `<span style="color:#ffc107; font-weight:bold;">● Prueba (${horasRest}h)</span>`;
            } else {
                activos++;
                const etiquetaTiempo = msRest <= 24 * 60 * 60 * 1000 ? `${horasRest}h` : `${diasRest}d`;
                estadoBadge = `<span style="color:#28a745; font-weight:bold;">● Activa (${etiquetaTiempo})</span>`;
            }

            const fechaVence = venceEn ? new Date(venceEn).toLocaleDateString('es-CO') : '---';
            const nombreSeguro = nombreNeg.replace(/'/g, "");

            tbody.innerHTML += `
                <tr>
                    <td><strong>${nombreNeg}</strong></td>
                    <td style="font-size:13px;">${correo}</td>
                    <td style="font-weight:bold; color: var(--primary-orange);">${formatCOP(precioNeg)}</td>
                    <td>${estadoBadge}</td>
                    <td style="font-size:13px;">${fechaVence}</td>
                    <td>
                        <div style="display:flex; gap:6px; flex-wrap:wrap;">
                            <button class="sa-btn" style="background:#28a745;" onclick="gestionarLicencia('${uid}', 30, '${correo}')">+30 Días</button>
                            <button class="sa-btn" style="background:#007bff;" onclick="gestionarLicencia('${uid}', 7, '${correo}')">+7 Días</button>
                            <button class="sa-btn" style="background:#ff9800; color:#121212;" onclick="abrirModalPrecio('${uid}', '${nombreSeguro}', ${precioNeg})">💰 Precio</button>
                            <button class="sa-btn" style="background:#dc3545;" onclick="suspenderLicencia('${uid}')">Cortar</button>
                        </div>
                    </td>
                </tr>`;
        });

        document.getElementById('sa-total').innerText = total;
        document.getElementById('sa-activos').innerText = activos;
        document.getElementById('sa-prueba').innerText = prueba;
        document.getElementById('sa-vencidos').innerText = vencidos;

        if (total === 0) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">Aún no hay clientes registrados. Crea una cuenta en Firebase Auth y cuando inicien sesión aparecerán aquí.</td></tr>';
        }
    } catch (err) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#dc3545;">Error leyendo usuarios. Verifica las reglas de Firebase.</td></tr>';
    }
};

window.abrirModalPrecio = function(uid, nombreNeg, precioActual) {
    uidEditandoPrecio = uid;
    document.getElementById('precio-admin-negocio').innerText = `Establecimiento: ${nombreNeg}`;
    document.getElementById('input-precio-admin').value = new Intl.NumberFormat('es-CO').format(precioActual || PRECIO_BASE_MENSUAL);
    document.getElementById('modal-precio-admin').style.display = 'block';
};

window.cerrarModalPrecio = function() {
    uidEditandoPrecio = null;
    document.getElementById('modal-precio-admin').style.display = 'none';
};

document.getElementById('btn-guardar-precio-admin').addEventListener('click', async () => {
    if (!uidEditandoPrecio) return;
    const nuevoPrecio = limpiarNumero(document.getElementById('input-precio-admin').value);
    if (nuevoPrecio <= 0) {
        mostrarAlerta('Precio inválido', 'Ingresa un valor mayor a 0.', 'warning');
        return;
    }
    try {
        await db.ref(`usuarios/${uidEditandoPrecio}/licencia`).update({ precio: nuevoPrecio });
        cerrarModalPrecio();
        mostrarAlerta('Precio Actualizado', `La nueva tarifa mensual quedó en ${formatCOP(nuevoPrecio)}.`, 'success');
        cargarPanelSuperAdmin();
    } catch (err) {
        mostrarAlerta('Error', 'No se pudo actualizar el precio.', 'error');
    }
});

window.gestionarLicencia = async function(uid, dias, correo) {
    const ahora = obtenerTiempoServidor();
    const snap = await db.ref(`usuarios/${uid}/licencia`).once('value');
    const actual = snap.val() || {};
    const base = (actual.venceEn && actual.venceEn > ahora && actual.estado === 'activa') ? actual.venceEn : ahora;
    const nuevoVence = base + (dias * 24 * 60 * 60 * 1000);

    await db.ref(`usuarios/${uid}/licencia`).update({
        correo: actual.correo || correo,
        precio: obtenerPrecioLicencia(actual),
        estado: 'activa',
        venceEn: nuevoVence
    });
    mostrarAlerta('Licencia Actualizada', `Se agregaron ${dias} días a ${correo}.`, 'success');
    cargarPanelSuperAdmin();
};

window.suspenderLicencia = function(uid) {
    mostrarConfirmacion('Suspender Cuenta', '¿Deseas bloquear el acceso de este negocio inmediatamente?', async () => {
        await db.ref(`usuarios/${uid}/licencia`).update({
            estado: 'suspendida',
            venceEn: obtenerTiempoServidor() - 1000
        });
        cargarPanelSuperAdmin();
    });
};

// ==========================================
// 7. RENDERIZADO DE TABLAS Y VISTAS
// ==========================================
function renderizarVistas() {
    const tbodyInventario = document.querySelector('#tabla-inventario tbody');
    const tbodyVentas = document.querySelector('#tabla-ventas tbody');
    const tbodyRegistro = document.querySelector('#tabla-registro tbody');
    const tbodyFacturas = document.querySelector('#tabla-facturas tbody');
    const listaImeis = document.getElementById('lista-imeis');
    const listaImeisVentas = document.getElementById('lista-imeis-ventas');

    if (tbodyInventario) tbodyInventario.innerHTML = '';
    if (listaImeis) listaImeis.innerHTML = '';

    inventario.forEach((equipo, index) => {
        if (!equipo || !equipo.imei) return;
        if (tbodyInventario) tbodyInventario.innerHTML += `
            <tr>
                <td style="color: var(--primary-orange); font-weight: bold;">${index + 1}</td>
                <td>${limpiarFecha(equipo.fecha)}</td><td>${equipo.imei}</td>
                <td><strong>${equipo.modelo}</strong></td><td>${equipo.ram}/${equipo.rom}</td>
                <td>${formatCOP(equipo.precio_entrada)}</td>
            </tr>`;
        if (listaImeis) listaImeis.innerHTML += `<option value="${equipo.imei}">${equipo.modelo}</option>`;
    });

    if (tbodyVentas) tbodyVentas.innerHTML = '';
    if (listaImeisVentas) listaImeisVentas.innerHTML = '';

    const selectMes = document.getElementById('filtro-mes-ventas');
    const mesActualFiltro = selectMes ? selectMes.value : 'todos';

    let mesesDisponibles = new Set();
    ventas.forEach(v => {
        const match = String(v.fecha_hora_venta).match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (match) mesesDisponibles.add(`${match[2].padStart(2, '0')}/${match[3]}`);
    });

    if (selectMes) {
        selectMes.innerHTML = '<option value="todos">Mes: Todos</option>';
        const nombresMeses = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
        Array.from(mesesDisponibles).sort().reverse().forEach(mes => {
            const [m, a] = mes.split('/');
            const opt = document.createElement('option');
            opt.value = mes;
            opt.textContent = `${nombresMeses[parseInt(m) - 1]} ${a}`;
            if (mes === mesActualFiltro) opt.selected = true;
            selectMes.appendChild(opt);
        });
    }

    const ventasFiltradas = ventas.filter(v => {
        if (!v || !v.imei) return false;
        if (mesActualFiltro === 'todos') return true;
        const match = String(v.fecha_hora_venta).match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (match) return `${match[2].padStart(2, '0')}/${match[3]}` === mesActualFiltro;
        return true;
    });

    let totalVentaCalculado = 0;
    let totalGananciaCalculado = 0;

    ventasFiltradas.forEach(venta => {
        let valorNetoVenta = venta.venta_neta !== undefined ? venta.venta_neta : (venta.precio_venta - (venta.cuota_fantasma || 0));

        totalVentaCalculado += valorNetoVenta;
        totalGananciaCalculado += venta.ganancia;

        let textoAbono = `<br><small style="color: #888;">Precio: ${formatCOP(venta.precio_venta)}`;
        if (venta.cuota_inicial > 0) textoAbono += `<br>Inicial Real: ${formatCOP(venta.cuota_inicial)}`;
        if (venta.cuota_fantasma > 0) textoAbono += `<br>Abono Plat.: ${formatCOP(venta.cuota_fantasma)}`;
        textoAbono += `</small>`;

        if (tbodyVentas) tbodyVentas.innerHTML += `
            <tr>
                <td style="font-size: 13px;">${limpiarFecha(venta.fecha_hora_venta)}</td>
                <td>${venta.imei}</td><td><strong>${venta.modelo}</strong></td>
                <td>${formatCOP(venta.precio_entrada)}</td>
                <td><span style="color: #dc3545; font-weight: bold;">${formatCOP(valorNetoVenta)}</span> ${textoAbono}</td>
                <td style="color: var(--primary-orange); font-size: 13px;">${venta.plataforma || 'N/A'}</td>
                <td style="color: #28a745; font-weight: bold;">+ ${formatCOP(venta.ganancia)}</td>
            </tr>`;

        if (listaImeisVentas) listaImeisVentas.innerHTML += `<option value="${venta.imei}">${venta.modelo}</option>`;
    });

    if (ventasFiltradas.length > 0 && tbodyVentas) {
        tbodyVentas.innerHTML += `
            <tr style="background-color: rgba(255, 102, 0, 0.1);">
                <td colspan="4" style="text-align: right; font-weight: bold; color: var(--primary-orange); font-size: 15px;">TOTALES ${mesActualFiltro === 'todos' ? 'GENERALES' : 'DEL MES'}:</td>
                <td style="font-weight: bold; color: #dc3545; font-size: 15px;">${formatCOP(totalVentaCalculado)}</td>
                <td></td>
                <td style="font-weight: bold; color: #28a745; font-size: 15px;">+ ${formatCOP(totalGananciaCalculado)}</td>
            </tr>`;
    }

    if (tbodyRegistro) {
        tbodyRegistro.innerHTML = '';
        registroHistorico.forEach(equipo => {
            if (!equipo || !equipo.imei) return;
            tbodyRegistro.innerHTML += `
                <tr>
                    <td>${limpiarFecha(equipo.fecha)}</td><td>${equipo.imei}</td>
                    <td><strong>${equipo.modelo}</strong></td><td>${equipo.ram}/${equipo.rom}</td>
                    <td>${formatCOP(equipo.precio_entrada)}</td>
                </tr>`;
        });
    }

    if (tbodyFacturas) tbodyFacturas.innerHTML = '';

    const selectMesFacturas = document.getElementById('filtro-mes-facturas');
    let mesFiltroFacturas = selectMesFacturas ? selectMesFacturas.value : 'todos';

    if (selectMesFacturas && !selectMesFacturas.dataset.init) {
        const hoy = new Date();
        mesFiltroFacturas = `${String(hoy.getMonth() + 1).padStart(2, '0')}/${hoy.getFullYear()}`;
        selectMesFacturas.dataset.init = "true";
    }

    let mesesFacturasDisp = new Set();
    facturas.forEach(f => {
        const match = String(f.fecha_factura).match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (match) mesesFacturasDisp.add(`${match[2].padStart(2, '0')}/${match[3]}`);
    });

    if (selectMesFacturas) {
        selectMesFacturas.innerHTML = '<option value="todos">Mes: Todos</option>';
        const nombresMeses = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
        Array.from(mesesFacturasDisp).sort().reverse().forEach(mes => {
            const [m, a] = mes.split('/');
            const opt = document.createElement('option');
            opt.value = mes;
            opt.textContent = `${nombresMeses[parseInt(m) - 1]} ${a}`;
            if (mes === mesFiltroFacturas) opt.selected = true;
            selectMesFacturas.appendChild(opt);
        });

        if (selectMesFacturas.selectedIndex === -1) {
            selectMesFacturas.value = 'todos';
            mesFiltroFacturas = 'todos';
        }
    }

    const facturasFiltradas = facturas.filter(f => {
        if (!f || !f.cliente_nombre) return false;
        if (mesFiltroFacturas === 'todos') return true;
        const match = String(f.fecha_factura).match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (match) return `${match[2].padStart(2, '0')}/${match[3]}` === mesFiltroFacturas;
        return true;
    });

    facturasFiltradas.forEach(f => {
        const indexOriginal = facturas.indexOf(f);
        if (tbodyFacturas) tbodyFacturas.innerHTML += `
            <tr>
                <td style="font-size: 13px;">${limpiarFecha(f.fecha_factura)}</td>
                <td><strong>${f.cliente_nombre}</strong></td>
                <td>${f.cliente_cedula}</td>
                <td>${f.cliente_telefono}</td>
                <td>${f.modelo}<br><small style="color:var(--text-muted)">IMEI: ${f.imei}</small></td>
                <td style="color: var(--primary-orange);">${f.vendedor}</td>
                <td>
                    <div style="display:flex; gap:5px;">
                        <button class="btn-pdf" style="padding: 8px; background-color: #28a745;" onclick="descargarFacturaHistorica(${indexOriginal})" title="Descargar PDF WhatsApp"><i class="fas fa-download"></i></button>
                        <button class="btn-pdf" style="padding: 8px;" onclick="eliminarFactura(${indexOriginal})" title="Eliminar Factura"><i class="fas fa-trash"></i></button>
                    </div>
                </td>
            </tr>`;
    });
}

window.eliminarFactura = function(index) {
    const f = facturas[index];
    if (!f || !usuarioActual) return;

    mostrarConfirmacion(
        "Eliminar Factura",
        "¿Estás seguro de que deseas eliminar esta factura de forma permanente? Esta acción no se puede deshacer.",
        async function() {
            const key = f._key || f.id_factura;
            if (key) {
                await db.ref(`usuarios/${usuarioActual.uid}/facturas/${key}`).remove();
            }
        }
    );
};

// ==========================================
// 8. AUTOCOMPLETADO IMEI Y DUPLICADOS
// ==========================================
const tacDB = { "35912345": { modelo: "Samsung Galaxy A54", ram: 8, rom: 256 } };

async function autocompletarDatosIMEI(imei) {
    const equipoExistente = inventario.find(eq => eq && eq.imei && String(eq.imei) === String(imei));

    if (equipoExistente) {
        document.getElementById('modelo').value = "";
        document.getElementById('ram').value = "";
        document.getElementById('rom').value = "";

        document.getElementById('modelo').placeholder = "❌ IMEI YA REGISTRADO";
        document.getElementById('modelo').style.borderColor = "#dc3545";
        document.getElementById('imei').style.borderColor = "#dc3545";

        mostrarAlerta('IMEI Duplicado', `Este equipo (IMEI: ${equipoExistente.imei}) ya está en el inventario actual.\n\nModelo: ${equipoExistente.modelo}\nIngresado el: ${limpiarFecha(equipoExistente.fecha)}`, 'error');

        setTimeout(() => {
            document.getElementById('modelo').style.borderColor = "var(--border-color)";
            document.getElementById('imei').style.borderColor = "var(--border-color)";
            document.getElementById('imei').value = "";
            document.getElementById('modelo').placeholder = "Ej: Samsung Galaxy A54";
        }, 3500);
        return;
    }

    const tac = String(imei).substring(0, 8);
    const spinner = document.getElementById('loading-imei');
    const btnScan = document.getElementById('btn-scan-imei');

    if (spinner) spinner.style.display = 'block';
    if (btnScan) btnScan.style.display = 'none';

    await new Promise(resolve => setTimeout(resolve, 600));

    if (tacDB[tac]) {
        document.getElementById('modelo').value = tacDB[tac].modelo;
        document.getElementById('ram').value = tacDB[tac].ram;
        document.getElementById('rom').value = tacDB[tac].rom;
        document.getElementById('modelo').style.borderColor = "#28a745";
        setTimeout(() => { document.getElementById('modelo').style.borderColor = "var(--border-color)"; }, 1500);
        if (spinner) spinner.style.display = 'none';
        if (btnScan) btnScan.style.display = 'flex';
        return;
    }

    try {
        const respuesta = await fetch(`https://api.imeidb.org/v1/tac/${tac}`);
        if (!respuesta.ok) throw new Error("API denegada");
        const datos = await respuesta.json();

        document.getElementById('modelo').value = datos.model || "";
        document.getElementById('ram').value = datos.ram || "";
        document.getElementById('rom').value = datos.rom || "";
        document.getElementById('modelo').style.borderColor = "#28a745";
        setTimeout(() => { document.getElementById('modelo').style.borderColor = "var(--border-color)"; }, 1500);
    } catch (error) {
        document.getElementById('modelo').placeholder = `TAC (${tac}) no hallado, escribe el modelo...`;
        document.getElementById('modelo').style.borderColor = "#ffcc00";
        setTimeout(() => { document.getElementById('modelo').style.borderColor = "var(--border-color)"; }, 2500);
    } finally {
        if (spinner) spinner.style.display = 'none';
        if (btnScan) btnScan.style.display = 'flex';
    }
}

document.getElementById('imei').addEventListener('input', function(e) {
    const val = e.target.value;
    if (val.length === 15) {
        if (document.getElementById('loading-imei').style.display === 'block') return;
        autocompletarDatosIMEI(val);
    }
});

// ==========================================
// 9. INGRESOS Y VENTAS (FIREBASE REALTIME)
// ==========================================
document.getElementById('form-ingreso').addEventListener('submit', async function(e) {
    e.preventDefault();
    if (!usuarioActual) return;

    const imeiIngresado = String(document.getElementById('imei').value).trim();

    if (inventario.find(eq => eq && eq.imei && String(eq.imei) === imeiIngresado)) {
        mostrarAlerta('Atención', 'Este IMEI ya se encuentra registrado en el inventario actual.', 'warning');
        return;
    }

    const nuevoEquipo = {
        imei: imeiIngresado,
        fecha: document.getElementById('fecha').value,
        modelo: document.getElementById('modelo').value.trim(),
        ram: document.getElementById('ram').value,
        rom: document.getElementById('rom').value,
        precio_entrada: limpiarNumero(document.getElementById('precio_entrada').value)
    };

    const btnGuardar = this.querySelector('button[type="submit"]');
    const textoOriginal = btnGuardar.innerHTML;
    const fondoOriginal = btnGuardar.style.backgroundColor;

    try {
        await db.ref(`usuarios/${usuarioActual.uid}/inventario/${imeiIngresado}`).set(nuevoEquipo);
        await db.ref(`usuarios/${usuarioActual.uid}/registro`).push(nuevoEquipo);

        this.reset();
        document.getElementById('fecha').value = new Date().toISOString().split('T')[0];

        btnGuardar.innerHTML = '<i class="fas fa-check-circle"></i> ¡Equipo Agregado!';
        btnGuardar.style.backgroundColor = '#28a745';
        setTimeout(() => {
            btnGuardar.innerHTML = textoOriginal;
            btnGuardar.style.backgroundColor = fondoOriginal;
        }, 2000);
    } catch (err) {
        mostrarAlerta('Error', 'No se pudo guardar en la nube. Revisa tu conexión.', 'error');
    }
});

document.getElementById('buscar_imei').addEventListener('input', function(e) {
    const valorInput = e.target.value.trim();
    equipoEncontrado = inventario.find(eq => eq && eq.imei && String(eq.imei) === String(valorInput));

    const infoBox = document.getElementById('info-equipo-venta');
    const btnConfirmar = document.getElementById('btn-confirmar-venta');

    if (equipoEncontrado) {
        document.getElementById('detalle-modelo').innerText = `${equipoEncontrado.modelo} (${equipoEncontrado.ram}GB / ${equipoEncontrado.rom}GB)`;
        document.getElementById('detalle-costo').innerText = `Costo: ${formatCOP(equipoEncontrado.precio_entrada)}`;
        infoBox.style.display = 'block';
        btnConfirmar.disabled = false;
    } else {
        infoBox.style.display = 'none';
        btnConfirmar.disabled = true;
    }
});

document.getElementById('form-venta').addEventListener('submit', async function(e) {
    e.preventDefault();
    if (!equipoEncontrado || !usuarioActual) return;

    const precioVenta = limpiarNumero(document.getElementById('precio_venta').value);
    const plataformaSeleccionada = document.getElementById('plataforma_venta').value;

    const cuotaInput = document.getElementById('cuota_inicial');
    const cuotaInicialReal = cuotaInput && cuotaInput.value ? limpiarNumero(cuotaInput.value) : 0;

    const fantasmaInput = document.getElementById('cuota_fantasma');
    const cuotaFantasma = fantasmaInput && fantasmaInput.value ? limpiarNumero(fantasmaInput.value) : 0;

    const ventaNeta = precioVenta - cuotaFantasma;
    const saldoPendiente = precioVenta - cuotaInicialReal - cuotaFantasma;
    const ganancia = ventaNeta - equipoEncontrado.precio_entrada;

    const ahora = new Date();
    const { _key, ...equipoLimpio } = equipoEncontrado;
    const nuevaVenta = {
        ...equipoLimpio,
        fecha_hora_venta: `${ahora.toLocaleDateString('es-CO')} - ${ahora.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`,
        precio_venta: precioVenta,
        cuota_inicial: cuotaInicialReal,
        cuota_fantasma: cuotaFantasma,
        venta_neta: ventaNeta,
        saldo_pendiente: saldoPendiente,
        plataforma: plataformaSeleccionada,
        ganancia: ganancia
    };

    try {
        await db.ref(`usuarios/${usuarioActual.uid}/inventario/${_key || equipoEncontrado.imei}`).remove();
        await db.ref(`usuarios/${usuarioActual.uid}/ventas`).push(nuevaVenta);

        this.reset();
        document.getElementById('info-equipo-venta').style.display = 'none';
        document.getElementById('btn-confirmar-venta').disabled = true;
        equipoEncontrado = null;
        showTab('ventas');
    } catch (err) {
        mostrarAlerta('Error', 'No se pudo registrar la venta en la nube.', 'error');
    }
});

// ==========================================
// 10. ESCÁNER DE CÓDIGO DE BARRAS
// ==========================================
let escannerActivo = null;
let inputDestino = '';

window.abrirScanner = function(inputId) {
    inputDestino = inputId;
    document.getElementById('scanner-modal').style.display = 'block';

    escannerActivo = new Html5Qrcode("reader");
    escannerActivo.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 280, height: 100 } },
        onScanSuccess,
        () => {}
    ).catch(() => {
        mostrarAlerta('Permisos Denegados', 'Otorga permisos de cámara a tu navegador para poder escanear el código.', 'warning');
        cerrarScanner();
    });
};

window.cerrarScanner = function() {
    document.getElementById('scanner-modal').style.display = 'none';
    if (escannerActivo) {
        escannerActivo.stop().then(() => {
            escannerActivo.clear();
            escannerActivo = null;
        }).catch(err => console.log(err));
    }
};

function onScanSuccess(textoDecodificado) {
    const inputElement = document.getElementById(inputDestino);
    inputElement.value = textoDecodificado;
    inputElement.dispatchEvent(new Event('input', { bubbles: true }));
    cerrarScanner();
}

document.getElementById('fecha').value = new Date().toISOString().split('T')[0];

// ==========================================
// 11. REPORTES PDF (TABLAS)
// ==========================================
window.descargarPDF = function(tipo) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('l', 'mm', 'a4');
    const negocioNombre = configNegocio.nombre || "Inventario Premium";

    let titulo = "";
    let columnas = [];
    let filas = [];

    if (tipo === 'inventario') {
        titulo = `Inventario Actual - ${negocioNombre}`;
        columnas = ["N°", "Fecha", "IMEI", "Modelo", "RAM/ROM", "Precio Costo"];
        filas = inventario.map((eq, index) => [
            index + 1, limpiarFecha(eq.fecha), eq.imei, eq.modelo, `${eq.ram} / ${eq.rom}`, formatCOP(eq.precio_entrada)
        ]);
    } else if (tipo === 'ventas') {
        titulo = `Historial de Ventas - ${negocioNombre}`;
        columnas = ["Fecha Venta", "IMEI", "Modelo", "Plataforma", "Costo", "Venta Neta", "Ganancia"];

        const selectMes = document.getElementById('filtro-mes-ventas');
        const mesActualFiltro = selectMes ? selectMes.value : 'todos';

        const ventasFiltradasPDF = ventas.filter(v => {
            if (!v || !v.imei) return false;
            if (mesActualFiltro === 'todos') return true;
            const match = String(v.fecha_hora_venta).match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
            if (match) return `${match[2].padStart(2, '0')}/${match[3]}` === mesActualFiltro;
            return true;
        });

        let tVenta = 0;
        let tGanancia = 0;

        filas = ventasFiltradasPDF.map(v => {
            let valorNeto = v.venta_neta !== undefined ? v.venta_neta : (v.precio_venta - (v.cuota_fantasma || 0));
            tVenta += valorNeto;
            tGanancia += v.ganancia;

            return [
                limpiarFecha(v.fecha_hora_venta), v.imei, v.modelo, v.plataforma || 'Contado',
                formatCOP(v.precio_entrada), formatCOP(valorNeto), formatCOP(v.ganancia)
            ];
        });

        if (ventasFiltradasPDF.length > 0) {
            filas.push(["", "", "", "TOTALES:", "", formatCOP(tVenta), formatCOP(tGanancia)]);
        }
    } else if (tipo === 'registro') {
        titulo = `Registro Histórico Master - ${negocioNombre}`;
        columnas = ["Fecha Ingreso", "IMEI", "Modelo", "RAM/ROM", "Precio Costo"];
        filas = registroHistorico.map(eq => [
            limpiarFecha(eq.fecha), eq.imei, eq.modelo, `${eq.ram} / ${eq.rom}`, formatCOP(eq.precio_entrada)
        ]);
    } else if (tipo === 'facturas') {
        titulo = `Historial de Facturas - ${negocioNombre}`;
        columnas = ["Fecha", "Cliente", "Cédula", "Teléfono", "Equipo / IMEI", "Vendedor"];

        const selectMes = document.getElementById('filtro-mes-facturas');
        const mesFiltro = selectMes ? selectMes.value : 'todos';

        const filtradasPDF = facturas.filter(f => {
            if (!f || !f.cliente_nombre) return false;
            if (mesFiltro === 'todos') return true;
            const match = String(f.fecha_factura).match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
            if (match) return `${match[2].padStart(2, '0')}/${match[3]}` === mesFiltro;
            return true;
        });

        filas = filtradasPDF.map(f => [
            limpiarFecha(f.fecha_factura), f.cliente_nombre, f.cliente_cedula, f.cliente_telefono,
            `${f.modelo}\n(${f.imei})`, f.vendedor
        ]);
    }

    doc.setFontSize(18);
    doc.setTextColor(255, 102, 0);
    doc.text(titulo, 14, 20);
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Reporte generado el: ${new Date().toLocaleString('es-CO')}`, 14, 28);

    doc.autoTable({
        startY: 35,
        head: [columnas],
        body: filas,
        theme: 'grid',
        headStyles: { fillColor: [255, 102, 0], textColor: [255, 255, 255], fontStyle: 'bold' },
        styles: { fontSize: 10, textColor: [0, 0, 0], cellPadding: 4 },
        didParseCell: function(data) {
            if (data.section === 'body') {
                const nombreColumna = columnas[data.column.index];
                if (nombreColumna === "Precio Costo" || nombreColumna === "Costo") { data.cell.styles.textColor = [40, 167, 69]; data.cell.styles.fontStyle = 'bold'; }
                if (nombreColumna === "Venta" || nombreColumna === "Venta Neta") { data.cell.styles.textColor = [220, 53, 69]; data.cell.styles.fontStyle = 'bold'; }
                if (nombreColumna === "Plataforma") { data.cell.styles.textColor = [0, 123, 255]; data.cell.styles.fontStyle = 'bold'; }
                if (data.row.raw && data.row.raw[3] === "TOTALES:") {
                    data.cell.styles.fontStyle = 'bold';
                    data.cell.styles.fillColor = [255, 240, 230];
                }
            }
        }
    });

    const nombreArchivo = titulo.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
    doc.save(`${nombreArchivo}.pdf`);
};

// ==========================================
// 12. FACTURACIÓN POS (80mm) Y PDF A4
// ==========================================
let firmaRealizada = false;

const canvasFirma = document.getElementById('firma_cliente');
let ctxFirma = canvasFirma ? canvasFirma.getContext('2d') : null;
let dibujando = false;

if (canvasFirma) {
    const obtenerPos = (e) => {
        const rect = canvasFirma.getBoundingClientRect();
        const clienteX = e.touches ? e.touches[0].clientX : e.clientX;
        const clienteY = e.touches ? e.touches[0].clientY : e.clientY;
        return { x: (clienteX - rect.left) * (canvasFirma.width / rect.width), y: (clienteY - rect.top) * (canvasFirma.height / rect.height) };
    };

    const iniciar = (e) => { e.preventDefault(); dibujando = true; const pos = obtenerPos(e); ctxFirma.beginPath(); ctxFirma.moveTo(pos.x, pos.y); };
    const dibujar = (e) => {
        if (!dibujando) return;
        e.preventDefault();
        const pos = obtenerPos(e);
        ctxFirma.lineTo(pos.x, pos.y);
        ctxFirma.strokeStyle = '#000000';
        ctxFirma.lineWidth = 2;
        ctxFirma.stroke();
        firmaRealizada = true;
    };
    const detener = () => { dibujando = false; ctxFirma.closePath(); };

    canvasFirma.addEventListener('mousedown', iniciar);
    canvasFirma.addEventListener('mousemove', dibujar);
    canvasFirma.addEventListener('mouseup', detener);
    canvasFirma.addEventListener('mouseleave', detener);
    canvasFirma.addEventListener('touchstart', iniciar, { passive: false });
    canvasFirma.addEventListener('touchmove', dibujar, { passive: false });
    canvasFirma.addEventListener('touchend', detener);

    window.limpiarFirma = () => {
        if (ctxFirma) {
            ctxFirma.fillStyle = "#ffffff";
            ctxFirma.fillRect(0, 0, canvasFirma.width, canvasFirma.height);
            firmaRealizada = false;
        }
    };
    limpiarFirma();
}

const inputBuscarFactura = document.getElementById('buscar_imei_factura');
if (inputBuscarFactura) {
    inputBuscarFactura.addEventListener('input', function(e) {
        const valorInput = e.target.value.trim();
        equipoVendidoEncontrado = ventas.find(eq => eq && eq.imei && String(eq.imei) === String(valorInput));

        const infoBox = document.getElementById('info-equipo-factura');
        const btnGenerar = document.getElementById('btn-generar-factura');

        if (equipoVendidoEncontrado) {
            document.getElementById('detalle-modelo-factura').innerText = `${equipoVendidoEncontrado.modelo}`;
            document.getElementById('detalle-venta-factura').innerText = `Vendido por: ${formatCOP(equipoVendidoEncontrado.precio_venta)} (${equipoVendidoEncontrado.plataforma || 'Contado'})`;
            infoBox.style.display = 'block';
            btnGenerar.disabled = false;
        } else {
            infoBox.style.display = 'none';
            btnGenerar.disabled = true;
        }
    });
}

const formFactura = document.getElementById('form-factura');
if (formFactura) {
    formFactura.addEventListener('submit', async function(e) {
        e.preventDefault();
        if (!equipoVendidoEncontrado || !usuarioActual) return;

        const nombre = document.getElementById('cliente_nombre').value.toUpperCase();
        const cedula = document.getElementById('cliente_cedula').value;
        const telefono = document.getElementById('cliente_telefono').value;
        const vendedor = document.getElementById('vendedor_nombre').value;

        const cuotas = document.getElementById('factura_cuotas') ? document.getElementById('factura_cuotas').value : '';
        const valorCuota = document.getElementById('factura_valor_cuota') ? document.getElementById('factura_valor_cuota').value : '';
        const frecuencia = document.getElementById('factura_frecuencia') ? document.getElementById('factura_frecuencia').value : '15';
        const firmaDatos = (canvasFirma && firmaRealizada) ? canvasFirma.toDataURL('image/jpeg', 0.6) : null;

        const numeroFactura = "FAC-" + Math.floor(Date.now() / 1000).toString();

        imprimirTicketPOS(equipoVendidoEncontrado, nombre, cedula, telefono, vendedor, firmaDatos, cuotas, valorCuota, frecuencia, numeroFactura);

        const nuevaFactura = {
            id_factura: numeroFactura,
            fecha_factura: new Date().toLocaleDateString('es-CO'),
            cliente_nombre: nombre,
            cliente_cedula: cedula,
            cliente_telefono: telefono,
            vendedor: vendedor,
            imei: equipoVendidoEncontrado.imei,
            modelo: equipoVendidoEncontrado.modelo,
            plataforma: equipoVendidoEncontrado.plataforma || 'Contado',
            precio_total: equipoVendidoEncontrado.precio_venta,
            cuota_inicial: equipoVendidoEncontrado.cuota_inicial || 0,
            cuota_fantasma: equipoVendidoEncontrado.cuota_fantasma || 0,
            venta_neta: equipoVendidoEncontrado.venta_neta !== undefined ? equipoVendidoEncontrado.venta_neta : (equipoVendidoEncontrado.precio_venta - (equipoVendidoEncontrado.cuota_fantasma || 0)),
            saldo_pendiente: equipoVendidoEncontrado.saldo_pendiente !== undefined ? equipoVendidoEncontrado.saldo_pendiente : equipoVendidoEncontrado.precio_venta,
            cuotas: cuotas || 0,
            valor_cuota: valorCuota || 0,
            frecuencia_dias: frecuencia || '15'
        };

        try {
            await db.ref(`usuarios/${usuarioActual.uid}/facturas/${numeroFactura}`).set(nuevaFactura);
            mostrarAlerta('Operación Exitosa', 'La factura fue enviada a imprimir y guardada en el historial.', 'success');
        } catch (err) {
            console.log("Error guardando factura:", err);
        }

        this.reset();
        limpiarFirma();
        document.getElementById('info-equipo-factura').style.display = 'none';
        document.getElementById('btn-generar-factura').disabled = true;
        equipoVendidoEncontrado = null;
    });
}

function imprimirTicketPOS(equipo, cliente, cedula, telefono, vendedor, firmaClienteBase64, cuotas, valorCuota, frecuencia, numeroFactura) {
    const fechaActual = new Date().toLocaleString('es-CO');

    let cuotaR = equipo.cuota_inicial || 0;
    let cuotaF = equipo.cuota_fantasma || 0;
    let abonoMostrar = cuotaR + cuotaF;
    let saldoMostrar = equipo.precio_venta - abonoMostrar;

    let firmaHTML = firmaClienteBase64
        ? `<img src="${firmaClienteBase64}" style="max-width: 150px; max-height: 60px; display: block; margin: 0 auto; filter: grayscale(100%);">`
        : `<div style="font-family: 'Brush Script MT', cursive; font-size: 20px; text-align: center; padding: 5px 0;">${cliente}</div>`;

    let logoRuta = configNegocio.logoBase64 || (window.location.origin + window.location.pathname.replace('index.html', '') + 'logo.png');
    const negNombre = (configNegocio.nombre || "INVENTARIO PREMIUM").toUpperCase();
    const negNit = configNegocio.nit || "";
    const negDir = configNegocio.direccion || "";
    const negCiudad = configNegocio.ciudad || "";
    const negTel = configNegocio.telefono || "";
    const negGarantia = configNegocio.garantia || CONFIG_DEFAULT.garantia;

    let ticketHTML = `
    <html>
    <head>
        <title>Ticket POS</title>
        <style>
            @page { margin: 0; size: 80mm 210mm; }
            body {
                font-family: 'Courier New', Courier, monospace;
                font-size: 11px; color: #000;
                width: 72mm; margin: 0; padding: 2mm 0;
                background: white;
            }
            .t-center { text-align: center; }
            .t-left { text-align: left; }
            .t-bold { font-weight: bold; }
            .t-divider { border-top: 1px dashed #000; margin: 6px 0; }
            table { width: 100%; font-size: 11px; border-collapse: collapse; }
            td { padding: 2px 2px 2px 0; }
            .td-value { text-align: right; white-space: nowrap; }
        </style>
    </head>
    <body onload="window.print(); window.onafterprint = function(){ window.close(); }">
        <div class="t-center">
            <img src="${logoRuta}" style="max-width: 120px; max-height: 70px; object-fit: contain; filter: grayscale(100%);" onerror="this.style.display='none'">
            <div class="t-bold" style="font-size: 15px; margin-top: 4px;">${negNombre}</div>
            ${negNit ? `<div>NIT: ${negNit}</div>` : ''}
            ${negDir ? `<div>${negDir}</div>` : ''}
            ${negCiudad ? `<div>${negCiudad}</div>` : ''}
            ${negTel ? `<div>Tel: ${negTel}</div>` : ''}
        </div>
        <div class="t-divider"></div>
        <div><strong>FACTURA:</strong> ${numeroFactura}</div>
        <div><strong>FECHA:</strong> ${fechaActual}</div>
        <div><strong>CAJERO:</strong> ${vendedor.toUpperCase()}</div>
        <div class="t-divider"></div>
        <div class="t-center t-bold">DATOS DEL CLIENTE</div>
        <div>Nombre: ${cliente}</div>
        <div>CC/NIT: ${cedula}</div>
        <div>Teléfono: ${telefono}</div>
        <div class="t-divider"></div>
        <div class="t-center t-bold">DESCRIPCIÓN DEL EQUIPO</div>
        <div>1x ${equipo.modelo}</div>
        <div>IMEI: ${equipo.imei}</div>
        <div class="t-divider"></div>
        <table>
            <tr><td class="t-left">TOTAL:</td><td class="td-value">${formatCOP(equipo.precio_venta)}</td></tr>
            ${abonoMostrar > 0 ? `
            <tr><td class="t-left">ABONO:</td><td class="td-value">${formatCOP(abonoMostrar)}</td></tr>
            <tr><td class="t-left t-bold">SALDO:</td><td class="td-value t-bold">${formatCOP(saldoMostrar)}</td></tr>` : ''}
            <tr><td class="t-left">MÉTODO:</td><td class="td-value">${equipo.plataforma || 'Contado'}</td></tr>
        </table>
    `;

    if (cuotas > 0) {
        ticketHTML += `
            <div class="t-divider"></div>
            <div class="t-center t-bold">PLAN DE PAGOS</div>
            <div>Cuotas: ${cuotas}</div>
            <div>Valor: $${valorCuota}</div>
            <div>Cada: ${frecuencia} días</div>
        `;
    }

    ticketHTML += `
        <div class="t-divider"></div>
        <div style="font-size: 10px; text-align: justify;">
            <div class="t-center t-bold" style="margin-bottom: 3px;">TÉRMINOS DE GARANTÍA</div>
            ${negGarantia}
        </div>
        <div class="t-divider"></div>
        <div class="t-center" style="margin-top: 15px;">
            ${firmaHTML}
            <div style="border-top: 1px solid #000; width: 80%; margin: 0 auto;"></div>
            <div style="margin-top: 3px;">Firma Cliente / Comprador</div>
            <div>CC: ${cedula}</div>
        </div>
        <div class="t-center t-bold" style="margin-top: 15px; font-size: 13px;">
            ¡GRACIAS POR SU COMPRA!
        </div>
    </body>
    </html>
    `;

    let ventanaImpresion = window.open('', '', 'width=400,height=600');
    if (ventanaImpresion) {
        ventanaImpresion.document.write(ticketHTML);
        ventanaImpresion.document.close();
    } else {
        mostrarAlerta('Ventana Bloqueada', 'Permite las ventanas emergentes en tu navegador para poder abrir el ticket de impresión.', 'warning');
    }
}

window.descargarFacturaHistorica = function(index) {
    const f = facturas[index];
    if (!f) return;

    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF('p', 'mm', 'a4');

        const negNombre = (configNegocio.nombre || "INVENTARIO PREMIUM").toUpperCase();
        const negNit = configNegocio.nit || "";
        const negDir = [configNegocio.direccion, configNegocio.ciudad].filter(Boolean).join(", ");
        const negTel = configNegocio.telefono || "";
        const negGarantia = configNegocio.garantia || CONFIG_DEFAULT.garantia;

        if (configNegocio.logoBase64) {
            try {
                doc.addImage(configNegocio.logoBase64, 'JPEG', 14, 12, 28, 28, 'logo', 'FAST');
            } catch (err) {}
        } else {
            const logoImg = document.getElementById('bg-logo-img');
            if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
                try {
                    const tempCanvas = document.createElement('canvas');
                    tempCanvas.width = 200; tempCanvas.height = 200;
                    const tCtx = tempCanvas.getContext('2d');
                    tCtx.fillStyle = "#ffffff";
                    tCtx.fillRect(0, 0, 200, 200);
                    tCtx.drawImage(logoImg, 0, 0, 200, 200);
                    doc.addImage(tempCanvas.toDataURL('image/jpeg', 0.6), 'JPEG', 14, 12, 28, 28, 'logo', 'FAST');
                } catch (err) {}
            }
        }

        doc.setFont("helvetica", "bold"); doc.setFontSize(22); doc.setTextColor(255, 102, 0);
        doc.text(negNombre, 105, 20, { align: 'center' });
        doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(100, 100, 100);
        if (negNit) doc.text(`NIT: ${negNit}`, 105, 26, { align: 'center' });
        if (negDir) doc.text(negDir, 105, 31, { align: 'center' });
        if (negTel) doc.text(`Tel: ${negTel}`, 105, 36, { align: 'center' });

        doc.setFontSize(12); doc.setTextColor(0, 0, 0);
        doc.text(`FACTURA DE VENTA: ${f.id_factura || 'COPIA'}`, 14, 50);
        doc.text(`FECHA DE COMPRA: ${f.fecha_factura}`, 14, 57);

        doc.setDrawColor(255, 102, 0); doc.setLineWidth(0.5); doc.line(14, 62, 196, 62);

        doc.setFontSize(11); doc.text("DATOS DEL CLIENTE:", 14, 70);
        doc.setFontSize(10); doc.setTextColor(50, 50, 50);
        doc.text(`Nombre: ${f.cliente_nombre}`, 14, 77);
        doc.text(`C.C / NIT: ${f.cliente_cedula}`, 14, 83);
        doc.text(`Teléfono: ${f.cliente_telefono}`, 14, 89);

        doc.autoTable({
            startY: 97,
            head: [["Cant.", "Descripción del Equipo", "IMEI", "Plataforma", "Valor Total"]],
            body: [["1", f.modelo, f.imei, f.plataforma, formatCOP(f.precio_total)]],
            theme: 'grid', headStyles: { fillColor: [255, 102, 0] }, styles: { fontSize: 10, cellPadding: 5 }
        });

        let finalY = doc.lastAutoTable.finalY + 5;

        let cuotaR = f.cuota_inicial || 0;
        let cuotaF = f.cuota_fantasma || 0;
        let abonoMostrar = cuotaR + cuotaF;
        let saldoMostrar = f.precio_total - abonoMostrar;

        if (abonoMostrar > 0) {
            doc.setFontSize(10); doc.setFont("helvetica", "bold");
            doc.text(`Valor Total: ${formatCOP(f.precio_total)}`, 130, finalY + 2);
            doc.text(`Cuota Inicial (Abono): ${formatCOP(abonoMostrar)}`, 130, finalY + 8);
            doc.setTextColor(220, 53, 69);
            doc.text(`Saldo a Financiar: ${formatCOP(saldoMostrar)}`, 130, finalY + 14);
            doc.setTextColor(0, 0, 0);
            finalY += 22;
        } else {
            doc.setFontSize(10); doc.setFont("helvetica", "bold");
            doc.text(`Total Pagado: ${formatCOP(f.precio_total)}`, 130, finalY + 2);
            finalY += 10;
        }

        if (f.cuotas > 0) {
            doc.setDrawColor(200, 200, 200); doc.setFillColor(245, 245, 245);
            doc.rect(14, finalY, 182, 12, 'FD');
            doc.setFontSize(9); doc.setTextColor(0, 0, 0); doc.setFont("helvetica", "bold");
            doc.text("PLAN DE PAGOS:", 18, finalY + 7);
            doc.setFont("helvetica", "normal");
            let textoCredito = `N° Cuotas: ${f.cuotas}    |    Valor Cuota: $${f.valor_cuota}    |    Frecuencia: Cada ${f.frecuencia_dias} días`;
            doc.text(textoCredito, 50, finalY + 7);
            finalY += 20;
        } else {
            finalY += 5;
        }

        doc.setFontSize(11); doc.setTextColor(220, 53, 69);
        doc.text("TÉRMINOS Y CONDICIONES DE GARANTÍA", 14, finalY);
        doc.setFontSize(9); doc.setTextColor(80, 80, 80);

        const lineasGarantia = doc.splitTextToSize(negGarantia, 182);
        let yPos = finalY + 7;
        doc.text(lineasGarantia, 14, yPos);
        yPos += (lineasGarantia.length * 5) + 5;

        doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.3);
        doc.setFont("times", "italic"); doc.setFontSize(16); doc.setTextColor(0, 0, 150);
        doc.text(f.vendedor, 50, yPos + 27, { align: 'center' });

        doc.setFont("times", "italic"); doc.setFontSize(22); doc.setTextColor(0, 0, 0);
        doc.text(f.cliente_nombre, 160, yPos + 22, { align: 'center' });

        doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(0, 0, 0);
        doc.line(20, yPos + 30, 80, yPos + 30);
        doc.text("Firma Vendedor Autorizado", 50, yPos + 35, { align: 'center' });
        doc.text(negNombre, 50, yPos + 40, { align: 'center' });

        doc.line(130, yPos + 30, 190, yPos + 30);
        doc.setFont("helvetica", "italic"); doc.setTextColor(150, 150, 150);
        doc.text("Firma Digital", 160, yPos + 27, { align: 'center' });
        doc.setTextColor(0, 0, 0);
        doc.text("Firma Cliente / Comprador", 160, yPos + 35, { align: 'center' });
        doc.setFont("helvetica", "bold"); doc.text(f.cliente_nombre, 160, yPos + 40, { align: 'center' });
        doc.setFont("helvetica", "normal"); doc.text(`C.C: ${f.cliente_cedula}`, 160, yPos + 45, { align: 'center' });

        const nombreArchivo = `Factura_${f.cliente_nombre.replace(/ /g, "_")}_${f.modelo}.pdf`;
        doc.save(nombreArchivo);
    } catch (error) {
        mostrarAlerta('Error del Sistema', 'No se pudo descargar el PDF.', 'error');
    }
};