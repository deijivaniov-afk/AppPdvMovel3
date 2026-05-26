// app.js - Scanner otimizado para captura de códigos
(function() {
    const STORAGE_KEYS = {
        PRODUTOS: 'pdv_produtos',
        VENDAS: 'pdv_vendas',
        CONFIG_LOJA: 'pdv_config_loja'
    };

    let produtos = [];
    let vendas = [];
    let carrinho = [];
    let scanner = null;
    let editandoProdutoId = null;
    let filtroPeriodo = { inicio: '', fim: '' };
    let configLoja = { nome: 'PDV MOBILE', endereco: '', documento: '', telefone: '' };
    let lastScanTime = 0;
    const SCAN_COOLDOWN = 500;

    function formatCurrency(value) {
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
    }

    function formatDateTime() {
        return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date());
    }

    function formatDate(date) {
        return new Intl.DateTimeFormat('pt-BR').format(new Date(date));
    }

    function showToast(message, duration = 2000) {
        const toast = document.getElementById('toastMsg');
        if (toast) {
            toast.textContent = message;
            toast.style.opacity = '1';
            setTimeout(() => { toast.style.opacity = '0'; }, duration);
        }
    }

    function showConfirm(message, onConfirm) {
        const modal = document.getElementById('modalConfirm');
        const msgEl = document.getElementById('modalMessage');
        const confirmBtn = document.getElementById('modalConfirmBtn');
        const cancelBtn = document.getElementById('modalCancelBtn');
        
        if (!modal) return;
        
        msgEl.textContent = message;
        modal.style.display = 'flex';
        
        const close = () => { modal.style.display = 'none'; };
        
        confirmBtn.onclick = () => {
            close();
            if (onConfirm) onConfirm();
        };
        cancelBtn.onclick = close;
    }

    function normalizeBarcode(code) {
        if (!code) return '';
        return code.trim().replace(/\s/g, '').replace(/[\x00-\x1F\x7F]/g, '');
    }

    function salvarDados() {
        localStorage.setItem(STORAGE_KEYS.PRODUTOS, JSON.stringify(produtos));
        localStorage.setItem(STORAGE_KEYS.VENDAS, JSON.stringify(vendas));
        localStorage.setItem(STORAGE_KEYS.CONFIG_LOJA, JSON.stringify(configLoja));
    }

    function carregarDados() {
        const produtosSalvos = localStorage.getItem(STORAGE_KEYS.PRODUTOS);
        const vendasSalvas = localStorage.getItem(STORAGE_KEYS.VENDAS);
        const configSalva = localStorage.getItem(STORAGE_KEYS.CONFIG_LOJA);
        
        if (produtosSalvos) produtos = JSON.parse(produtosSalvos);
        if (vendasSalvas) vendas = JSON.parse(vendasSalvas);
        if (configSalva) configLoja = { ...configLoja, ...JSON.parse(configSalva) };
        
        produtos = produtos.map(p => ({ ...p, stock: p.stock !== undefined ? p.stock : 0 }));
        
        if (produtos.length === 0) {
            produtos = [
                { id: Date.now() + 1, nome: 'Coca-Cola 2L', preco: 9.99, codigo: '7891000012345', stock: 20 },
                { id: Date.now() + 2, nome: 'Água Mineral 500ml', preco: 2.50, codigo: '7891000012346', stock: 50 },
                { id: Date.now() + 3, nome: 'Batata Frita 150g', preco: 5.99, codigo: '7891000012347', stock: 15 },
                { id: Date.now() + 4, nome: 'Chocolate Barra 100g', preco: 4.50, codigo: '7891000012348', stock: 30 }
            ];
            salvarDados();
        }
    }

    function adicionarProduto(produto) {
        const codigoNormalizado = normalizeBarcode(produto.codigo);
        if (produtos.some(p => normalizeBarcode(p.codigo) === codigoNormalizado)) {
            showToast('❌ Código já cadastrado!');
            return false;
        }
        produtos.push({ ...produto, codigo: codigoNormalizado, id: Date.now(), stock: produto.stock || 0 });
        salvarDados();
        return true;
    }
    
    function atualizarProduto(id, dados) {
        const index = produtos.findIndex(p => p.id === id);
        if (index !== -1) {
            if (dados.codigo) dados.codigo = normalizeBarcode(dados.codigo);
            produtos[index] = { ...produtos[index], ...dados };
            salvarDados();
            return true;
        }
        return false;
    }
    
    function excluirProduto(id) {
        produtos = produtos.filter(p => p.id !== id);
        salvarDados();
    }
    
    function buscarProdutoPorCodigo(codigo) {
        const codigoNormalizado = normalizeBarcode(codigo);
        return produtos.find(p => normalizeBarcode(p.codigo) === codigoNormalizado);
    }

    function adicionarAoCarrinho(produto, quantidade = 1) {
        const itemExistente = carrinho.find(item => item.codigo === produto.codigo);
        if (itemExistente) {
            itemExistente.quantidade += quantidade;
            itemExistente.subtotal = itemExistente.preco * itemExistente.quantidade;
        } else {
            carrinho.push({
                id: produto.id, codigo: produto.codigo, nome: produto.nome,
                preco: produto.preco, quantidade: quantidade, subtotal: produto.preco * quantidade
            });
        }
        atualizarCarrinhoUI();
    }
    
    function removerDoCarrinho(index) {
        carrinho.splice(index, 1);
        atualizarCarrinhoUI();
    }
    
    function alterarQuantidade(index, delta) {
        const item = carrinho[index];
        const novaQuantidade = item.quantidade + delta;
        if (novaQuantidade <= 0) {
            removerDoCarrinho(index);
        } else {
            item.quantidade = novaQuantidade;
            item.subtotal = item.preco * novaQuantidade;
            atualizarCarrinhoUI();
        }
    }
    
    function limparCarrinho() {
        carrinho = [];
        atualizarCarrinhoUI();
    }
    
    function getTotalCarrinho() {
        return carrinho.reduce((total, item) => total + item.subtotal, 0);
    }
    
    function atualizarCarrinhoUI() {
        const container = document.getElementById('cartItemsContainer');
        const totalEl = document.getElementById('totalAmount');
        const totalItemsEl = document.getElementById('totalItems');
        const cartCountEl = document.getElementById('cartCount');
        
        if (!container) return;
        
        if (carrinho.length === 0) {
            container.innerHTML = `<div class="empty-state"><span>🛍️</span><p>Nenhum produto</p><small>Escaneie um código</small></div>`;
            if (totalEl) totalEl.textContent = formatCurrency(0);
            if (totalItemsEl) totalItemsEl.textContent = '0 itens';
            if (cartCountEl) cartCountEl.textContent = '0';
            return;
        }
        
        container.innerHTML = carrinho.map((item, idx) => `
            <div class="cart-item">
                <div class="cart-info">
                    <div class="cart-nome">${escapeHtml(item.nome)}</div>
                    <div class="cart-preco">${formatCurrency(item.preco)}</div>
                </div>
                <div class="cart-quantidade">
                    <button class="qty-btn" data-index="${idx}" data-delta="-1">-</button>
                    <span class="cart-qty-num">${item.quantidade}</span>
                    <button class="qty-btn" data-index="${idx}" data-delta="1">+</button>
                </div>
                <div class="cart-subtotal">${formatCurrency(item.subtotal)}</div>
                <button class="remove-item" data-index="${idx}">✕</button>
            </div>
        `).join('');
        
        if (totalEl) totalEl.textContent = formatCurrency(getTotalCarrinho());
        if (totalItemsEl) totalItemsEl.textContent = `${carrinho.reduce((t, i) => t + i.quantidade, 0)} itens`;
        if (cartCountEl) cartCountEl.textContent = carrinho.length;
        
        document.querySelectorAll('.qty-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                alterarQuantidade(parseInt(btn.dataset.index), parseInt(btn.dataset.delta));
            });
        });
        
        document.querySelectorAll('.remove-item').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                removerDoCarrinho(parseInt(btn.dataset.index));
            });
        });
    }
    
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    function registrarVenda(itens, total) {
        const venda = {
            id: Date.now(),
            data: new Date().toISOString(),
            dataFormatada: formatDateTime(),
            itens: itens.map(item => ({ ...item })),
            total: total,
            quantidadeItens: itens.reduce((sum, item) => sum + item.quantidade, 0)
        };
        
        vendas.unshift(venda);
        
        itens.forEach(item => {
            const produto = produtos.find(p => p.codigo === item.codigo);
            if (produto) produto.stock = Math.max(0, produto.stock - item.quantidade);
        });
        
        salvarDados();
        limparCarrinho();
        atualizarUltimasVendas();
        atualizarGestaoProdutos();
        atualizarRelatorios();
        showToast('✅ Venda finalizada!');
        mostrarCupom(venda);
    }
    
    function atualizarUltimasVendas() {
        const container = document.getElementById('ultimasVendasList');
        if (!container) return;
        
        const ultimas = vendas.slice(0, 5);
        if (ultimas.length === 0) {
            container.innerHTML = `<div class="empty-state"><span>📭</span><p>Nenhuma venda</p></div>`;
            return;
        }
        
        container.innerHTML = ultimas.map(venda => `
            <div class="venda-resumo" data-id="${venda.id}">
                <span>${venda.dataFormatada}</span>
                <strong>${formatCurrency(venda.total)}</strong>
            </div>
        `).join('');
        
        document.querySelectorAll('.venda-resumo').forEach(el => {
            el.addEventListener('click', () => {
                const venda = vendas.find(v => v.id === parseInt(el.dataset.id));
                if (venda) mostrarCupom(venda);
            });
        });
    }
    
    async function mostrarCupom(venda) {
        const modal = document.getElementById('modalCupom');
        if (!modal) return;
        
        const elements = {
            lojaNome: document.getElementById('cupomLojaNome'),
            lojaEndereco: document.getElementById('cupomLojaEndereco'),
            lojaDoc: document.getElementById('cupomLojaDoc'),
            vendaId: document.getElementById('cupomVendaId'),
            data: document.getElementById('cupomData'),
            total: document.getElementById('cupomTotal'),
            itensCount: document.getElementById('cupomItensCount'),
            itemsContainer: document.getElementById('cupomItemsList')
        };
        
        if (elements.lojaNome) elements.lojaNome.textContent = configLoja.nome || 'PDV MOBILE';
        if (elements.lojaEndereco) elements.lojaEndereco.textContent = configLoja.endereco || '---';
        if (elements.lojaDoc) elements.lojaDoc.textContent = configLoja.documento || '---';
        if (elements.vendaId) elements.vendaId.textContent = venda.id.toString().slice(-6);
        if (elements.data) elements.data.textContent = venda.dataFormatada;
        if (elements.total) elements.total.textContent = formatCurrency(venda.total);
        if (elements.itensCount) elements.itensCount.textContent = venda.quantidadeItens;
        if (elements.itemsContainer) {
            elements.itemsContainer.innerHTML = venda.itens.map(item => `
                <div class="cupom-item-line">
                    <span>${escapeHtml(item.nome.substring(0, 20))}</span>
                    <span>${item.quantidade}x ${formatCurrency(item.preco)}</span>
                </div>
                <div class="cupom-item-line" style="margin-bottom: 4px;">
                    <span></span>
                    <span><strong>${formatCurrency(item.subtotal)}</strong></span>
                </div>
            `).join('');
        }
        
        modal.style.display = 'flex';
    }

    function getVendasFiltradas() {
        if (!filtroPeriodo.inicio && !filtroPeriodo.fim) return vendas;
        return vendas.filter(venda => {
            const dataVenda = venda.data.split('T')[0];
            if (filtroPeriodo.inicio && dataVenda < filtroPeriodo.inicio) return false;
            if (filtroPeriodo.fim && dataVenda > filtroPeriodo.fim) return false;
            return true;
        });
    }
    
    function atualizarRelatorios() {
        const vendasFiltradas = getVendasFiltradas();
        const totalVendas = vendasFiltradas.length;
        const faturamento = vendasFiltradas.reduce((sum, v) => sum + v.total, 0);
        const itensVendidos = vendasFiltradas.reduce((sum, v) => sum + v.quantidadeItens, 0);
        const ticketMedio = totalVendas > 0 ? faturamento / totalVendas : 0;
        
        const produtosCount = {};
        vendasFiltradas.forEach(v => v.itens.forEach(item => produtosCount[item.nome] = (produtosCount[item.nome] || 0) + item.quantidade));
        const produtoTop = Object.entries(produtosCount).sort((a, b) => b[1] - a[1])[0];
        
        const faturamentoEl = document.getElementById('statFaturamento');
        const totalVendasEl = document.getElementById('statTotalVendas');
        const itensEl = document.getElementById('statItensVendidos');
        const ticketEl = document.getElementById('statTicketMedio');
        const produtoTopEl = document.getElementById('statProdutoTop');
        
        if (faturamentoEl) faturamentoEl.textContent = formatCurrency(faturamento);
        if (totalVendasEl) totalVendasEl.textContent = totalVendas;
        if (itensEl) itensEl.textContent = itensVendidos;
        if (ticketEl) ticketEl.textContent = formatCurrency(ticketMedio);
        if (produtoTopEl) produtoTopEl.textContent = produtoTop ? produtoTop[0] : '-';
        
        const container = document.getElementById('vendasFiltradasList');
        if (container) {
            if (vendasFiltradas.length === 0) {
                container.innerHTML = '<div class="empty-state">Nenhuma venda no período</div>';
            } else {
                container.innerHTML = vendasFiltradas.map(venda => `
                    <div class="venda-item" data-id="${venda.id}">
                        <div class="venda-data">📅 ${venda.dataFormatada}</div>
                        <div class="venda-total">💰 ${formatCurrency(venda.total)}</div>
                        <div class="venda-itens">📦 ${venda.quantidadeItens} itens</div>
                    </div>
                `).join('');
                document.querySelectorAll('.venda-item').forEach(el => {
                    el.addEventListener('click', () => {
                        const venda = vendas.find(v => v.id === parseInt(el.dataset.id));
                        if (venda) mostrarCupom(venda);
                    });
                });
            }
        }
    }

    function atualizarGestaoProdutos() {
        const container = document.getElementById('produtosGestaoList');
        const searchInput = document.getElementById('searchProdutoGestao');
        const totalStockInfo = document.getElementById('totalStockInfo');
        
        if (!container) return;
        
        const searchTerm = searchInput?.value.toLowerCase() || '';
        const produtosFiltrados = produtos.filter(p => p.nome.toLowerCase().includes(searchTerm) || p.codigo.includes(searchTerm));
        const totalStock = produtos.reduce((sum, p) => sum + (p.stock || 0), 0);
        
        if (totalStockInfo) totalStockInfo.textContent = `${produtos.length} produtos | ${totalStock} estoque`;
        
        if (produtosFiltrados.length === 0) {
            container.innerHTML = '<div class="empty-state">Nenhum produto encontrado</div>';
            return;
        }
        
        container.innerHTML = produtosFiltrados.map(prod => `
            <div class="produto-item">
                <div class="produto-info">
                    <div class="produto-nome">${escapeHtml(prod.nome)}</div>
                    <div class="produto-detalhes">
                        <span>📷 ${prod.codigo}</span>
                        <span class="produto-preco">${formatCurrency(prod.preco)}</span>
                        <span class="produto-stock">📦 ${prod.stock || 0}</span>
                    </div>
                </div>
                <div class="produto-actions">
                    <button class="btn-action edit-prod" data-id="${prod.id}">✏️</button>
                    <button class="btn-action delete-prod" data-id="${prod.id}">🗑️</button>
                </div>
            </div>
        `).join('');
        
        document.querySelectorAll('.edit-prod').forEach(btn => {
            btn.addEventListener('click', () => editarProduto(parseInt(btn.dataset.id)));
        });
        
        document.querySelectorAll('.delete-prod').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = parseInt(btn.dataset.id);
                showConfirm(`Excluir "${produtos.find(p => p.id === id)?.nome}"?`, () => {
                    excluirProduto(id);
                    atualizarGestaoProdutos();
                    showToast('✅ Produto excluído');
                });
            });
        });
    }
    
    function editarProduto(id) {
        const produto = produtos.find(p => p.id === id);
        if (!produto) return;
        
        editandoProdutoId = id;
        const nomeInput = document.getElementById('prodNome');
        const precoInput = document.getElementById('prodPreco');
        const stockInput = document.getElementById('prodStock');
        const barcodeInput = document.getElementById('prodBarcode');
        const addBtn = document.getElementById('addProductBtn');
        const cancelBtn = document.getElementById('cancelEditBtn');
        
        if (nomeInput) nomeInput.value = produto.nome;
        if (precoInput) precoInput.value = produto.preco;
        if (stockInput) stockInput.value = produto.stock || 0;
        if (barcodeInput) barcodeInput.value = produto.codigo;
        if (addBtn) addBtn.textContent = '✏️ Salvar';
        if (cancelBtn) cancelBtn.style.display = 'block';
    }
    
    function cancelarEdicao() {
        editandoProdutoId = null;
        const inputs = ['prodNome', 'prodPreco', 'prodStock', 'prodBarcode'];
        inputs.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const addBtn = document.getElementById('addProductBtn');
        const cancelBtn = document.getElementById('cancelEditBtn');
        if (addBtn) addBtn.textContent = '➕ Adicionar';
        if (cancelBtn) cancelBtn.style.display = 'none';
    }
    
    function salvarProdutoForm() {
        const nome = document.getElementById('prodNome')?.value.trim() || '';
        const preco = parseFloat(document.getElementById('prodPreco')?.value || '0');
        const stock = parseInt(document.getElementById('prodStock')?.value || '0') || 0;
        const codigo = normalizeBarcode(document.getElementById('prodBarcode')?.value.trim() || '');
        
        if (!nome || isNaN(preco) || preco <= 0 || !codigo) {
            showToast('❌ Preencha todos os campos');
            return;
        }
        
        if (editandoProdutoId) {
            atualizarProduto(editandoProdutoId, { nome, preco, stock, codigo });
            showToast('✅ Produto atualizado');
        } else {
            if (!adicionarProduto({ nome, preco, codigo, stock })) return;
            showToast('✅ Produto adicionado');
        }
        
        cancelarEdicao();
        atualizarGestaoProdutos();
    }

    // ==================== SCANNER OTIMIZADO ====================
    async function iniciarScanner() {
        const readerElement = document.getElementById('full-reader');
        if (!readerElement) return;
        
        if (scanner) {
            try { await scanner.stop(); scanner.clear(); } catch(e) {}
        }
        
        scanner = new Html5Qrcode("full-reader");
        
        try {
            await scanner.start(
                { facingMode: "environment" },
                {
                    fps: 30,
                    qrbox: { width: 300, height: 200 },
                    aspectRatio: 1.0
                },
                (decodedText) => {
                    const now = Date.now();
                    if (now - lastScanTime < SCAN_COOLDOWN) return;
                    lastScanTime = now;
                    
                    if (navigator.vibrate) navigator.vibrate(50);
                    
                    const codigo = normalizeBarcode(decodedText);
                    console.log('Código capturado:', codigo);
                    
                    const produto = buscarProdutoPorCodigo(codigo);
                    if (produto) {
                        adicionarAoCarrinho(produto);
                        showToast(`✅ ${produto.nome} adicionado!`, 800);
                    } else {
                        showToast(`⚠️ Código: ${codigo} não cadastrado`, 2000);
                        mostrarCadastroRapido(codigo);
                    }
                },
                (error) => { if (error && error.includes('NotFoundException')) return; }
            );
            console.log('Scanner iniciado com sucesso');
        } catch (err) {
            console.error("Erro:", err);
            showToast('❌ Erro ao acessar câmera', 3000);
        }
    }
    
    async function reiniciarScanner() {
        if (scanner) {
            try { await scanner.stop(); scanner.clear(); } catch(e) {}
        }
        setTimeout(() => iniciarScanner(), 100);
    }
    
    function mostrarCadastroRapido(codigo) {
        const modal = document.getElementById('modalCadastroRapido');
        const messageEl = document.getElementById('modalCadastroMessage');
        const nomeInput = document.getElementById('cadastroRapidoNome');
        const precoInput = document.getElementById('cadastroRapidoPreco');
        const stockInput = document.getElementById('cadastroRapidoStock');
        
        if (!modal) return;
        
        if (messageEl) messageEl.innerHTML = `📦 Produto não cadastrado<br><small>Código: ${codigo}</small>`;
        if (nomeInput) nomeInput.value = '';
        if (precoInput) precoInput.value = '';
        if (stockInput) stockInput.value = '1';
        
        modal.style.display = 'flex';
        
        const confirmBtn = document.getElementById('cadastroRapidoConfirmBtn');
        const cancelBtn = document.getElementById('cadastroRapidoCancelBtn');
        
        const handleConfirm = () => {
            const nome = nomeInput?.value.trim() || '';
            const preco = parseFloat(precoInput?.value || '0');
            const stock = parseInt(stockInput?.value || '0') || 0;
            
            if (!nome || isNaN(preco) || preco <= 0) {
                showToast('❌ Preencha nome e preço');
                return;
            }
            
            if (adicionarProduto({ nome, preco, codigo, stock })) {
                showToast('✅ Produto cadastrado!');
                atualizarGestaoProdutos();
                const novoProduto = buscarProdutoPorCodigo(codigo);
                if (novoProduto) adicionarAoCarrinho(novoProduto);
                modal.style.display = 'none';
            }
        };
        
        if (confirmBtn) confirmBtn.onclick = handleConfirm;
        if (cancelBtn) cancelBtn.onclick = () => modal.style.display = 'none';
    }

    // ==================== BACKUP E CONFIGURAÇÕES ====================
    function fazerBackup() {
        const dados = { produtos, vendas, configLoja };
        const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pdv_backup_${new Date().toISOString().slice(0, 19)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('💾 Backup criado!');
    }
    
    function restaurarBackup(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const dados = JSON.parse(e.target.result);
                if (dados.produtos) produtos = dados.produtos;
                if (dados.vendas) vendas = dados.vendas;
                if (dados.configLoja) configLoja = { ...configLoja, ...dados.configLoja };
                salvarDados();
                atualizarGestaoProdutos();
                atualizarUltimasVendas();
                atualizarRelatorios();
                showToast('✅ Dados restaurados!');
            } catch (err) {
                showToast('❌ Arquivo inválido');
            }
        };
        reader.readAsText(file);
    }
    
    function limparProdutos() {
        showConfirm('⚠️ Remover TODOS os produtos?', () => {
            produtos = [];
            salvarDados();
            if (produtos.length === 0) {
                produtos = [
                    { id: Date.now() + 1, nome: 'Coca-Cola 2L', preco: 9.99, codigo: '7891000012345', stock: 20 },
                    { id: Date.now() + 2, nome: 'Água Mineral 500ml', preco: 2.50, codigo: '7891000012346', stock: 50 },
                    { id: Date.now() + 3, nome: 'Batata Frita 150g', preco: 5.99, codigo: '7891000012347', stock: 15 },
                    { id: Date.now() + 4, nome: 'Chocolate Barra 100g', preco: 4.50, codigo: '7891000012348', stock: 30 }
                ];
                salvarDados();
            }
            atualizarGestaoProdutos();
            showToast('✅ Produtos resetados');
        });
    }
    
    function limparHistorico() {
        showConfirm('⚠️ Remover TODO o histórico?', () => {
            vendas = [];
            salvarDados();
            atualizarUltimasVendas();
            atualizarRelatorios();
            showToast('✅ Histórico limpo');
        });
    }
    
    function resetarSistema() {
        showConfirm('⚠️ RESET TOTAL: todos os dados serão perdidos!', () => {
            localStorage.clear();
            produtos = [];
            vendas = [];
            carrinho = [];
            if (produtos.length === 0) {
                produtos = [
                    { id: Date.now() + 1, nome: 'Coca-Cola 2L', preco: 9.99, codigo: '7891000012345', stock: 20 },
                    { id: Date.now() + 2, nome: 'Água Mineral 500ml', preco: 2.50, codigo: '7891000012346', stock: 50 },
                    { id: Date.now() + 3, nome: 'Batata Frita 150g', preco: 5.99, codigo: '7891000012347', stock: 15 },
                    { id: Date.now() + 4, nome: 'Chocolate Barra 100g', preco: 4.50, codigo: '7891000012348', stock: 30 }
                ];
                salvarDados();
            }
            atualizarCarrinhoUI();
            atualizarGestaoProdutos();
            atualizarUltimasVendas();
            atualizarRelatorios();
            showToast('✅ Sistema resetado');
        });
    }
    
    function configurarLoja() {
        const modal = document.getElementById('modalConfigLoja');
        const nomeInput = document.getElementById('lojaNome');
        const enderecoInput = document.getElementById('lojaEndereco');
        const documentoInput = document.getElementById('lojaDocumento');
        const telefoneInput = document.getElementById('lojaTelefone');
        
        if (!modal) return;
        
        if (nomeInput) nomeInput.value = configLoja.nome || '';
        if (enderecoInput) enderecoInput.value = configLoja.endereco || '';
        if (documentoInput) documentoInput.value = configLoja.documento || '';
        if (telefoneInput) telefoneInput.value = configLoja.telefone || '';
        
        modal.style.display = 'flex';
        
        const salvar = () => {
            configLoja = {
                nome: document.getElementById('lojaNome')?.value || 'PDV MOBILE',
                endereco: document.getElementById('lojaEndereco')?.value || '',
                documento: document.getElementById('lojaDocumento')?.value || '',
                telefone: document.getElementById('lojaTelefone')?.value || ''
            };
            salvarDados();
            modal.style.display = 'none';
            showToast('✅ Dados salvos');
        };
        
        const cancelar = () => { modal.style.display = 'none'; };
        
        const salvarBtn = document.getElementById('salvarLojaBtn');
        const cancelarBtn = document.getElementById('cancelarLojaBtn');
        if (salvarBtn) salvarBtn.onclick = salvar;
        if (cancelarBtn) cancelarBtn.onclick = cancelar;
    }
    
    async function salvarCupomImagem() {
        const cupomElement = document.getElementById('cupomContent');
        if (!cupomElement) return;
        try {
            const canvas = await html2canvas(cupomElement, { scale: 2 });
            const link = document.createElement('a');
            link.download = `cupom_${new Date().getTime()}.png`;
            link.href = canvas.toDataURL();
            link.click();
            showToast('💾 Imagem salva!');
        } catch (err) {
            showToast('❌ Erro ao salvar');
        }
    }
    
    function exportarRelatorio() {
        const vendasFiltradas = getVendasFiltradas();
        const blob = new Blob([JSON.stringify({ geradoEm: new Date().toISOString(), vendas: vendasFiltradas }, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `relatorio_${new Date().toISOString().slice(0, 19)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('📊 Relatório exportado!');
    }
    
    function exportarProdutos() {
        const blob = new Blob([JSON.stringify(produtos, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `produtos_${new Date().toISOString().slice(0, 19)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('📦 Produtos exportados!');
    }
    
    function importarProdutosCSV(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const lines = e.target.result.split(/\r?\n/);
            let imported = 0;
            for (const line of lines) {
                const parts = line.trim().split(/[;,,\t]/);
                if (parts.length >= 3) {
                    const nome = parts[0].trim();
                    const preco = parseFloat(parts[1].replace(',', '.'));
                    const codigo = parts[2].trim();
                    const stock = parts.length >= 4 ? parseInt(parts[3]) || 0 : 0;
                    if (nome && !isNaN(preco) && preco > 0 && codigo && adicionarProduto({ nome, preco, codigo, stock })) imported++;
                }
            }
            atualizarGestaoProdutos();
            showToast(`📦 Importados: ${imported} produtos`);
        };
        reader.readAsText(file, 'UTF-8');
    }

    // ==================== TABS ====================
    function initTabs() {
        document.querySelectorAll('.tab-btn').forEach(tab => {
            tab.addEventListener('click', () => {
                const tabId = tab.dataset.tab;
                document.querySelectorAll('.tab-btn').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
                tab.classList.add('active');
                const target = document.getElementById(`tab-${tabId}`);
                if (target) target.classList.add('active');
                if (tabId === 'produtos') atualizarGestaoProdutos();
                if (tabId === 'relatorios') atualizarRelatorios();
            });
        });
    }

    // ==================== EVENT LISTENERS ====================
    function initEventListeners() {
        const finalizarBtn = document.getElementById('finalizarVendaBtn');
        if (finalizarBtn) finalizarBtn.addEventListener('click', () => {
            if (carrinho.length === 0) showToast('❌ Carrinho vazio!');
            else registrarVenda(carrinho, getTotalCarrinho());
        });
        
        const clearCartBtn = document.getElementById('clearCartBtn');
        if (clearCartBtn) clearCartBtn.addEventListener('click', () => {
            if (carrinho.length > 0) showConfirm('Limpar carrinho?', limparCarrinho);
        });
        
        const addProductBtn = document.getElementById('addProductBtn');
        if (addProductBtn) addProductBtn.addEventListener('click', salvarProdutoForm);
        
        const cancelEditBtn = document.getElementById('cancelEditBtn');
        if (cancelEditBtn) cancelEditBtn.addEventListener('click', cancelarEdicao);
        
        const resetScannerBtn = document.getElementById('resetScannerBtn');
        if (resetScannerBtn) resetScannerBtn.addEventListener('click', reiniciarScanner);
        
        const searchInput = document.getElementById('searchProdutoGestao');
        if (searchInput) searchInput.addEventListener('input', () => atualizarGestaoProdutos());
        
        const aplicarFiltroBtn = document.getElementById('aplicarFiltroBtn');
        if (aplicarFiltroBtn) aplicarFiltroBtn.addEventListener('click', () => {
            filtroPeriodo = { inicio: document.getElementById('filtroDataInicio')?.value || '', fim: document.getElementById('filtroDataFim')?.value || '' };
            atualizarRelatorios();
        });
        
        const limparFiltroBtn = document.getElementById('limparFiltroBtn');
        if (limparFiltroBtn) limparFiltroBtn.addEventListener('click', () => {
            const inicio = document.getElementById('filtroDataInicio');
            const fim = document.getElementById('filtroDataFim');
            if (inicio) inicio.value = '';
            if (fim) fim.value = '';
            filtroPeriodo = { inicio: '', fim: '' };
            atualizarRelatorios();
        });
        
        const exportRelatorioBtn = document.getElementById('exportRelatorioBtn');
        if (exportRelatorioBtn) exportRelatorioBtn.addEventListener('click', exportarRelatorio);
        
        const exportProductsBtn = document.getElementById('exportProductsBtn');
        if (exportProductsBtn) exportProductsBtn.addEventListener('click', exportarProdutos);
        
        const backupBtn = document.getElementById('backupBtn');
        if (backupBtn) backupBtn.addEventListener('click', fazerBackup);
        
        const restoreInput = document.getElementById('restoreFileInput');
        if (restoreInput) restoreInput.addEventListener('change', (e) => {
            if (e.target.files[0]) restaurarBackup(e.target.files[0]);
            e.target.value = '';
        });
        
        const csvInput = document.getElementById('csvFileInput');
        if (csvInput) csvInput.addEventListener('change', (e) => {
            if (e.target.files[0]) importarProdutosCSV(e.target.files[0]);
            e.target.value = '';
        });
        
        const importBtn = document.getElementById('importProductsBtn');
        if (importBtn) importBtn.addEventListener('click', () => document.getElementById('csvFileInput')?.click());
        
        const clearProductsBtn = document.getElementById('clearAllProductsBtn');
        if (clearProductsBtn) clearProductsBtn.addEventListener('click', limparProdutos);
        
        const clearHistoryBtn = document.getElementById('clearAllHistoryBtn');
        if (clearHistoryBtn) clearHistoryBtn.addEventListener('click', limparHistorico);
        
        const resetSystemBtn = document.getElementById('resetSystemBtn');
        if (resetSystemBtn) resetSystemBtn.addEventListener('click', resetarSistema);
        
        const configLojaBtn = document.getElementById('configurarLojaBtn');
        if (configLojaBtn) configLojaBtn.addEventListener('click', configurarLoja);
        
        const fecharCupomBtn = document.getElementById('fecharCupomBtn');
        if (fecharCupomBtn) fecharCupomBtn.addEventListener('click', () => {
            const modal = document.getElementById('modalCupom');
            if (modal) modal.style.display = 'none';
        });
        
        const salvarCupomBtn = document.getElementById('salvarCupomBtn');
        if (salvarCupomBtn) salvarCupomBtn.addEventListener('click', salvarCupomImagem);
        
        document.querySelectorAll('.modal').forEach(modal => {
            modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
        });
    }

    // ==================== INICIALIZAÇÃO ====================
    function init() {
        carregarDados();
        initTabs();
        initEventListeners();
        atualizarCarrinhoUI();
        atualizarUltimasVendas();
        atualizarGestaoProdutos();
        atualizarRelatorios();
        setTimeout(() => iniciarScanner(), 500);
    }
    
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
// Espera a página carregar para adicionar o evento
document.addEventListener('DOMContentLoaded', function() {
    const botao = document.getElementById('btnAtivarCamera');
    
    if (botao) {
        botao.addEventListener('click', pedirPermissaoCamera);
    }
});

// Função que pede permissão (igual mostrei antes)
async function pedirPermissaoCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        alert("Seu dispositivo não suporta acesso direto à câmera.");
        return;
    }
    
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { exact: "environment" } }
        });
        
        // Se quiser mostrar a câmera na tela
        const video = document.getElementById('videoCamera');
        if (video) {
            video.style.display = 'block';
            video.srcObject = stream;
        } else {
            // Se não quiser mostrar, só para o stream
            stream.getTracks().forEach(track => track.stop());
        }
        
        alert("✅ Permissão concedida! Câmera pronta para uso.");
        
    } catch (erro) {
        alert("❌ Erro: " + erro.message);
    }
}