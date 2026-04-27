document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('analyzer-form');
    const submitBtn = document.getElementById('submit-btn');
    const loadingState = document.getElementById('loading-state');
    const errorState = document.getElementById('error-state');
    const errorMessage = document.getElementById('error-message');
    const resultsSection = document.getElementById('results-section');
    const resultsContainer = document.getElementById('results-container');

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const keyword = document.getElementById('keyword').value;
        const facebook_url = document.getElementById('facebook_url').value;
        const webhook_url = document.getElementById('webhook_url').value;
        const poll_webhook_url = document.getElementById('poll_webhook_url').value;

        // إنشاء معرّف فريد للطلب لمتابعته لاحقاً في الفحص
        const request_id = crypto.randomUUID();

        // Reset states
        errorState.classList.add('hidden');
        resultsSection.classList.add('hidden');
        resultsContainer.innerHTML = '';

        // Show loading
        loadingState.classList.remove('hidden');
        submitBtn.disabled = true;

        try {
            const response = await fetch(webhook_url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify({
                    request_id: request_id,
                    keyword: keyword,
                    facebook_url: facebook_url
                })
            });

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            // n8n might return the response directly if configured to 'Respond to Webhook'
            const data = await response.json();

            // Check if n8n immediately responded with "processing"
            if (data && (data.status === 'processing' || data.status === 'pending')) {
                startPolling(poll_webhook_url, { request_id, keyword, facebook_url });
            } else {
                // Render results
                renderResults(data);
                loadingState.classList.add('hidden');
                resultsSection.classList.remove('hidden');
                submitBtn.disabled = false;
            }

        } catch (error) {
            console.error('Error fetching data:', error);

            // If the error is related to network drop or gateway timeout (caused by n8n long processing)
            if (error.message.includes('Failed to fetch') || error.message.includes('504') || error.message.includes('502') || error.message.includes('NetworkError')) {
                // Start polling instead of failing
                startPolling(poll_webhook_url, { request_id, keyword, facebook_url });
            } else {
                loadingState.classList.add('hidden');
                errorMessage.textContent = 'تعذر الاتصال بـ Webhook. التفاصيل: ' + error.message;
                errorState.classList.remove('hidden');
                submitBtn.disabled = false;
            }
        }
    });

    let pollInterval = null;

    function startPolling(pollUrl, searchParams) {
        let attempts = 0;
        const maxAttempts = 30; // 5 minutes max (30 * 10 seconds)

        const loadingText = document.querySelector('#loading-state h2');
        const loadingDesc = document.querySelector('#loading-state p');
        loadingText.textContent = "جاري التحليل واستخراج النتائج...";
        loadingDesc.innerHTML = "يقوم الذكاء الاصطناعي حالياً بالعمل في الخلفية.<br>الداشبورد يبحث الآن تلقائياً في قاعدة البيانات كل 10 ثوانٍ (يرجى الانتظار).";

        if (pollInterval) clearInterval(pollInterval);

        pollInterval = setInterval(async () => {
            attempts++;
            try {
                const res = await fetch(pollUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(searchParams)
                });

                if (res.ok) {
                    const data = await res.json();

                    // If the webhook returns data successfully
                    if (data && data.status !== 'pending' && data.status !== 'processing' && (Array.isArray(data) ? data.length > 0 : Object.keys(data).length > 0)) {
                        clearInterval(pollInterval);
                        loadingState.classList.add('hidden');
                        renderResults(data);
                        resultsSection.classList.remove('hidden');
                        submitBtn.disabled = false;
                    }
                }
            } catch (err) {
                console.log("Polling attempt failed, retrying...", err);
            }

            if (attempts >= maxAttempts) {
                clearInterval(pollInterval);
                loadingState.classList.add('hidden');
                errorMessage.innerHTML = `
                    <div style="color: #fca5a5; margin-bottom: 10px;">انتهى وقت الانتظار المخصص للبحث في قاعدة البيانات (5 دقائق).</div>
                    <div style="color: #f8fafc; font-size: 1.1rem;">
                        العملية ربما لا تزال قيد المعالجة أو حدث خطأ في النظام.<br>
                        يرجى مراجعة قاعدة البيانات يدوياً.
                    </div>
                `;
                errorState.classList.remove('hidden');
                submitBtn.disabled = false;
            }
        }, 10000); // 10 seconds
    }

    function renderResults(rawData) {
        // ⛔ إذا لسا ما خلص التحليل
        if (rawData.status === "pending" || rawData.status === "processing") {
            return;
        }

        // ✅ لما يكون جاهز
        const data = rawData.data || rawData;
        console.log(data);

        // Data could be an array of objects or a single object depending on n8n configuration.
        // Let's handle both.
        const items = Array.isArray(data) ? data : [data];

        if (items.length === 0 || (Object.keys(items[0]).length === 0)) {
            errorMessage.textContent = 'لم يتم إرجاع أي بيانات.';
            errorState.classList.remove('hidden');
            return;
        }

        items.forEach(item => {
            const card = document.createElement('div');
            card.className = 'result-card glass-panel';

            // Check if it's Google Ad format or Meta Ad format based on properties
            if (item.platform === 'Google Ads') {
                if (item.is_empty || item.no_ads_found) {
                    card.innerHTML = `
                        <div class="card-header">
                            <span class="competitor-name">${item.competitor_name || 'غير معروف'}</span>
                            <span class="platform-badge" style="background: rgba(100, 116, 139, 0.2); color: #94a3b8;">Google Ads</span>
                        </div>
                        <div style="display: flex; flex-direction: column; justify-content: center; align-items: center; padding: 40px 20px; text-align: center; gap: 15px; flex-grow: 1;">
                            <p style="color: var(--text-muted); font-size: 1.1rem; line-height: 1.6; font-weight: 600;">لا توجد إعلانات مدفوعة نشطة للمنافس على شبكة بحث جوجل حالياً.</p>
                        </div>
                    `;
                } else {
                    // Google Ad Render
                    card.innerHTML = `
                        <div class="card-header">
                            <span class="competitor-name">${item.competitor_name || 'غير معروف'}</span>
                            <span class="platform-badge">Google Ads</span>
                        </div>
                        
                        <div class="info-group">
                            <div class="info-label">العرض البيعي (Offer)</div>
                            <div class="info-value">${item.ai_offer || 'لا يوجد'}</div>
                        </div>

                        <div class="info-group">
                            <div class="info-label">الإجراء المطلوب (CTA)</div>
                            <div class="info-value">${item.ai_cta || 'لا يوجد'}</div>
                        </div>

                        <div class="info-group">
                            <div class="info-label">الكلمات المفتاحية المستهدفة</div>
                            <div class="keywords-list">
                                ${(item.ai_keywords || []).map(kw => `<span class="keyword-tag">${kw}</span>`).join('')}
                            </div>
                        </div>

                        <div class="info-group">
                            <div class="info-label">النص الأصلي للإعلان</div>
                            <div class="info-value" style="font-size: 0.9rem; color: var(--text-muted);">${item.raw_ad_text || 'غير متوفر'}</div>
                        </div>

                        ${item.ad_link && item.ad_link !== 'بدون رابط' ? `<a href="${item.ad_link}" target="_blank" class="ad-link-btn">رابط الإعلان</a>` : ''}
                    `;
                }
            } else if (item.analysis) {
                // Meta Ad Render (Video Analysis)
                const analysis = item.analysis;
                card.innerHTML = `
                    <div class="card-header">
                        <span class="competitor-name">${item.competitor_name || 'غير معروف'}</span>
                        <span class="platform-badge">Meta Ads (Video)</span>
                    </div>

                    <div class="score-badge">التقييم: ${analysis.evaluation_score || '-'}/10</div>

                    <div class="info-group">
                        <div class="info-label">الرسالة الخاطفة (Hook)</div>
                        <div class="info-value">${analysis.hook_transcript || 'غير متوفر'}</div>
                    </div>

                    <div class="info-group">
                        <div class="info-label">الدافع النفسي (Psychological Trigger)</div>
                        <div class="info-value">${analysis.psychological_trigger || 'غير متوفر'}</div>
                    </div>

                    <div class="info-group">
                        <div class="info-label">الجمهور المستهدف</div>
                        <div class="info-value">${analysis.target_audience || 'غير متوفر'}</div>
                    </div>

                    <div class="info-group">
                        <div class="info-label">سبب التقييم (Reasoning)</div>
                        <div class="info-value" style="font-size: 0.9rem;">${analysis.reasoning || 'غير متوفر'}</div>
                    </div>

                    ${item.media_url && item.media_url !== 'بدون رابط' ? `
                    <div class="ad-media">
                        <video controls preload="none" poster="https://via.placeholder.com/400x200?text=Video+Ad">
                            <source src="${item.media_url}" type="video/mp4">
                            متصفحك لا يدعم تشغيل الفيديو.
                        </video>
                    </div>
                    ` : ''}
                `;
            } else {
                // Fallback for unknown data structure
                card.innerHTML = `
                    <div class="card-header">
                        <span class="competitor-name">بيانات غير معروفة الهيكلية</span>
                    </div>
                    <pre style="direction: ltr; text-align: left; background: rgba(0,0,0,0.3); padding: 10px; border-radius: 8px; overflow-x: auto; font-size: 0.8rem;">${JSON.stringify(item, null, 2)}</pre>
                `;
            }

            resultsContainer.appendChild(card);
        });
    }
});
