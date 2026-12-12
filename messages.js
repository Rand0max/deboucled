
///////////////////////////////////////////////////////////////////////////////////////
// MESSAGES
///////////////////////////////////////////////////////////////////////////////////////

function getAllMessages(doc) {
    if (!doc) doc = document;
    // New JVC DOM ships two parallel renderings of each message on the same
    // page (hybrid component + fallback wrapper). Grab every .messageUser
    // descendant of #listMessages then dedupe by resolved message id,
    // preferring the variant actually rendered (visible dimensions) so that
    // author buttons aren't injected inside a hidden duplicate.
    //   variant A: <div class="messageUser js-hybrid-component" id="message-X">  (direct child of #listMessages)
    //   variant B: <div id="message-X"><div class="messageUser">...</div></div>  (classe sur enfant, id sur parent)
    // Legacy DOM: .conteneur-messages-pagi > div.bloc-message-forum
    const container = doc.querySelector('#listMessages, .conteneur-messages-pagi');
    if (!container) return [];

    const byId = new Map();
    const nodes = container.querySelectorAll(':scope > .messageUser, :scope > [id^="message-"] > .messageUser, :scope > div.bloc-message-forum, :scope > .bloc-message-forum');
    let anonIdx = 0;
    const isVisible = (node) => {
        try {
            if (doc !== document) return true; // detached doc: can't measure
            const r = node.getBoundingClientRect?.();
            if (!r) return true;
            return r.width > 0 && r.height > 0;
        } catch { return true; }
    };
    for (const node of nodes) {
        const id = node.id || node.closest('[id^="message-"]')?.id || node.getAttribute('data-id') || `__anon_${anonIdx++}`;
        const prev = byId.get(id);
        if (!prev) { byId.set(id, node); continue; }
        // Prefer the rendered variant: pick the one with non-zero dimensions.
        const prevVisible = isVisible(prev);
        const curVisible = isVisible(node);
        if (!prevVisible && curVisible) byId.set(id, node);
    }
    const result = [...byId.values()];
    if (result.length) return result;

    // Ultimate fallback: any messageUser / bloc-message-forum anywhere.
    return [...doc.querySelectorAll('.messageUser, div.bloc-message-forum')];
}

let deboucledMessageRehydrationObserver = null;
let deboucledRehydrationProcessing = false;

function markMessageProcessed(mu) {
    if (mu) mu.setAttribute('data-deboucled-processed', '1');
}

function isMessageProcessed(mu) {
    return !!mu && mu.getAttribute('data-deboucled-processed') === '1';
}

function getMessageAuthorText(messageElement) {
    return messageElement?.querySelector(JVC_SEL.messageAuthor)?.textContent?.trim() ?? '';
}

function getMessageAuthorControlState(messageElement) {
    return {
        hasBlacklistButton: !!messageElement?.querySelector('.deboucled-blacklist-author-button'),
        hasBoucledButton: !!messageElement?.querySelector('.deboucled-author-boucled-button'),
        hasFilterButton: !!messageElement?.querySelector('.deboucled-filter-logo,.deboucled-clearfilter-logo')
    };
}

function messageNeedsAuthorControlRepair(messageElement) {
    const author = getMessageAuthorText(messageElement);
    if (!author?.length) return false;

    const isSelf = userPseudo?.toLowerCase() === author.toLowerCase();
    const authorBlacklisted = getAuthorBlacklistMatches(author, isSelf)?.length > 0;
    const state = getMessageAuthorControlState(messageElement);

    return !state.hasBoucledButton ||
        !state.hasFilterButton ||
        (!isSelf && !authorBlacklisted && !state.hasBlacklistButton);
}

function setupMessageRehydrationObserver(messageOptions) {
    if (deboucledMessageRehydrationObserver) {
        deboucledMessageRehydrationObserver.disconnect();
        deboucledMessageRehydrationObserver = null;
    }
    const container = document.querySelector('#listMessages');
    if (!container || typeof MutationObserver === 'undefined') return;

    const resolveMessageElement = (candidate) => {
        if (!candidate || candidate.nodeType !== 1) return;
        return candidate.classList?.contains('messageUser')
            ? candidate
            : candidate.querySelector?.(':scope > .messageUser, .messageUser') || candidate.closest?.('.messageUser');
    };

    const repairAuthorControls = (messageElement) => {
        if (!messageNeedsAuthorControlRepair(messageElement)) return;
        const authorElement = messageElement.querySelector(JVC_SEL.messageAuthor);
        ensureDeboucledAuthorControls(messageElement, authorElement, messageOptions);
    };

    const repairExistingAuthorControls = () => {
        container.querySelectorAll(':scope > .messageUser, :scope > [id^="message-"] > .messageUser')
            .forEach((messageElement) => repairAuthorControls(messageElement));
    };

    const reprocess = (candidate) => {
        if (candidate?.matches?.('.deboucled-author-boucled-button,.deboucled-filter-logo,.deboucled-clearfilter-logo,.deboucled-blacklist-author-button,.deboucled-quote,.deboucled-badge,.deboucled-badge-container')) return;

        const mu = resolveMessageElement(candidate);
        if (!mu) return;

        if (isMessageProcessed(mu)) {
            repairAuthorControls(mu);
            return;
        }

        try {
            deboucledRehydrationProcessing = true;
            handleMessage(mu, messageOptions, false);
        } catch {
            // ignore observer races while JVC is hydrating messages
        } finally {
            deboucledRehydrationProcessing = false;
        }
    };

    repairExistingAuthorControls();

    deboucledMessageRehydrationObserver = new MutationObserver((mutations) => {
        if (deboucledRehydrationProcessing) return;
        for (const m of mutations) {
            if (m.type !== 'childList') continue;
            for (const n of m.addedNodes) reprocess(n);
        }
    });
    deboucledMessageRehydrationObserver.observe(container, {
        childList: true,
        subtree: true
    });

    setTimeout(() => repairExistingAuthorControls(), 1000);
}

function buildMessagesHeader() {
    if (hiddenMessages <= 0 || hiddenAuthorArray.length === 0) return;

    let ignoredMessageHeader = document.createElement('div');
    ignoredMessageHeader.id = 'deboucled-ignored-messages-header';
    ignoredMessageHeader.className = 'titre-bloc deboucled-ignored-messages';
    let pr = plural(hiddenMessages);
    ignoredMessageHeader.textContent = `${hiddenMessages} message${pr} ignoré${pr}`;

    let ignoredAuthors = document.createElement('span');
    ignoredAuthors.id = 'deboucled-ignored-messages-authors-header';
    ignoredAuthors.className = 'titre-bloc deboucled-messages-ignored-authors';
    ignoredAuthors.style.display = 'none';
    ignoredAuthors.textContent = [...hiddenAuthorArray].join(', ');

    let toggleIgnoredAuthors = document.createElement('a');
    toggleIgnoredAuthors.className = 'titre-bloc deboucled-toggle-ignored-authors';
    toggleIgnoredAuthors.setAttribute('role', 'button');
    toggleIgnoredAuthors.textContent = '(afficher)';
    toggleIgnoredAuthors.onclick = function () {
        if (ignoredAuthors.style.display === 'inline') {
            ignoredAuthors.style.display = 'none';
            toggleIgnoredAuthors.textContent = '(afficher)';
        }
        else {
            ignoredAuthors.style.display = 'inline';
            toggleIgnoredAuthors.textContent = '(cacher)';
        }
    };

    insertAfterTopPagination(ignoredMessageHeader);
    ignoredMessageHeader.appendChild(toggleIgnoredAuthors);
    ignoredMessageHeader.appendChild(ignoredAuthors);
}

function updateMessagesHeader() {
    let ignoredMessageHeader = document.querySelector('#deboucled-ignored-messages-header');
    if (!ignoredMessageHeader) {
        buildMessagesHeader();
        return;
    }

    if (hiddenMessages <= 0 || hiddenAuthorArray.length === 0) {
        ignoredMessageHeader.style.display = 'none';
    }
    else {
        ignoredMessageHeader.removeAttribute('style');
        let pr = plural(hiddenMessages);
        ignoredMessageHeader.firstChild.textContent = `${hiddenMessages} message${pr} ignoré${pr}`;

        let ignoredAuthors = document.querySelector('#deboucled-ignored-messages-authors-header');
        if (ignoredAuthors) {
            ignoredAuthors.textContent = [...hiddenAuthorArray].join(', ');
        }
    }
}

function removeMessage(element) {
    function removeElement(elem) {
        /* 
        Technique pour être compatible avec JVCGhost et JvArchive Compagnon :
         - on masque le message au lieu de le supprimer
         - on le met tout à la fin de la liste des messages pour ne pas casser le css jvc
        */

        elem.style.display = 'none';
        elem.setAttribute('blacklisted', true);
        const parent = elem.parentElement;
        parent.removeChild(elem);
        parent.appendChild(elem);

        //elem.remove();
    }
    if (element.previousElementSibling) removeElement(element.previousElementSibling);
    else if (element.nextElementSibling) removeElement(element.nextElementSibling);
    removeElement(element);
}

function buildDeboucledBlacklistButton(author, callbackAfter, className = 'deboucled-blacklist-author-button') {
    let dbcBlacklistButton = document.createElement('span');
    dbcBlacklistButton.setAttribute('title', 'Blacklister avec Déboucled');
    dbcBlacklistButton.setAttribute('class', `picto-msg-tronche ${className}`);
    dbcBlacklistButton.onclick = function () {
        addEntityBlacklist(authorBlacklistArray, author);
        refreshAuthorKeys();
        if (callbackAfter) callbackAfter();
    };
    return dbcBlacklistButton;
}

function upgradeJvcBlacklistButton(messageElement, author, optionShowJvcBlacklistButton) {
    // Idempotency: skip if we already injected our button in this message
    // (e.g. when the rehydration observer re-runs handleMessage).
    if (messageElement.querySelector('.deboucled-blacklist-author-button')) return true;

    let isSelf = userPseudo?.toLowerCase() === author.toLowerCase() || messageElement.querySelector('span.picto-msg-croix, .messageUser__action--delete, .messageUser__action[title*="Supprimer"]');
    if (isSelf) return true;

    let dbcBlacklistButton = buildDeboucledBlacklistButton(author, () => { window.location.reload(); });

    // New JVC layout (April 2026): inline actions next to "Citer le message" button.
    // The native "Blacklister" button is now hidden inside the "..." popup, so we
    // anchor our button to the visible inline quote action instead.
    const inlineQuoteButton = messageElement.querySelector('.messageUser__inlineActions .messageUser__action[title*="Citer"], .messageUser__inlineActions .messageUser__action[title*="Cite"]');
    let jvcBlacklistButton = messageElement.querySelector('span.picto-msg-tronche, .messageUser__action[title*="Blacklist"]');
    let logged = (jvcBlacklistButton !== null);

    if (inlineQuoteButton) {
        insertAfter(dbcBlacklistButton, inlineQuoteButton);
    }
    else if (logged) {
        insertAfter(dbcBlacklistButton, jvcBlacklistButton);
    }
    else {
        const messageOptionsElement = messageElement.querySelector(JVC_SEL.messageOptions);
        if (messageOptionsElement) {
            messageOptionsElement.appendChild(dbcBlacklistButton);
        }
        else {
            const authorAnchor = messageElement.querySelector(JVC_SEL.messageMpBloc);
            if (!authorAnchor) {
                return false;
            }
            insertAfter(dbcBlacklistButton, authorAnchor);
        }
    }

    if (!optionShowJvcBlacklistButton && logged) jvcBlacklistButton.style.display = 'none';

    return true;
}

function addAuthorButtons(nearbyElement, author, optionBoucledUseJvarchive) {
    if (!nearbyElement) return false;
    // Idempotency: if our buttons are already next to the pseudo, skip.
    const container = nearbyElement.parentElement;
    if (container?.querySelector(':scope > .deboucled-author-boucled-button') &&
        container?.querySelector(':scope > .deboucled-filter-logo,:scope > .deboucled-clearfilter-logo')) return true;

    let boucledButton = buildBoucledAuthorButton(author, optionBoucledUseJvarchive);
    insertAfter(boucledButton, nearbyElement);

    // let jvArchiveProfilButton = buildJvArchiveProfilButton(author);
    // insertAfter(jvArchiveProfilButton, boucledButton);

    let filterAuthorButton = buildFilterAuthorMessageButton(author);
    insertAfter(filterAuthorButton, boucledButton); // jvArchiveProfilButton);

    return true;
}

function ensureDeboucledAuthorControls(messageElement, authorElement, messageOptions) {
    if (!messageElement || !authorElement) return false;

    const author = authorElement.textContent.trim();
    if (!author?.length) return false;

    const isSelf = userPseudo?.toLowerCase() === author.toLowerCase();
    const authorBlacklisted = getAuthorBlacklistMatches(author, isSelf)?.length > 0;
    let blacklistReady = isSelf || authorBlacklisted;

    if (!blacklistReady) {
        let optionShowJvcBlacklistButton = store.get(storage_optionShowJvcBlacklistButton, storage_optionShowJvcBlacklistButton_default);
        blacklistReady = upgradeJvcBlacklistButton(messageElement, author, optionShowJvcBlacklistButton);
    }

    const mpBloc = messageElement.querySelector(JVC_SEL.messageMpBloc);
    const authorButtonsReady = addAuthorButtons(mpBloc, author, messageOptions.optionBoucledUseJvarchive);

    return blacklistReady && authorButtonsReady;
}

function buildAuthorBadges(authorElement, author, messageOptions, title) {
    let authorMarkedLoop = false;
    if (messageOptions.optionAntiLoopAiMode !== 0) {
        const isTopicAuthor = author.toLowerCase() === currentTopicAuthor;
        const topicLoop = getTopicLoop(isTopicAuthor ? title : undefined, author);
        if (topicLoop.isAuthorLoop) {
            authorMarkedLoop = true;
            markAuthorLoop(topicLoop.loopAuthor, authorElement, true, 'deboucled-badge-message');
        }
    }
    if (messageOptions.optionDisplayBadges) {
        buildAuthorBlacklistBadges(author, authorElement.parentElement, authorMarkedLoop ? ['boucledauthors'] : [], 'deboucled-badge-message');
    }
}

function handleJvChatAndTopicLive(messageOptions) {
    function removeLiveMessage(messageElement, author, topicLiveEvent) {
        if (topicLiveEvent) topicLiveEvent.detail.cancel();
        else removeMessage(messageElement);
        hiddenMessages++;
        hiddenAuthorArray.add(author);
        if (!topicLiveEvent) updateMessagesHeader();
        saveTotalHidden();
    }

    function handleBlacklistedAuthor(messageElement, authorElement, author, topicLiveEvent) {
        if (messageOptions.optionHideMessages) {
            removeLiveMessage(messageElement, author, topicLiveEvent);
            return true;
        }
        else {
            highlightBlacklistedAuthor(messageElement, authorElement);
            let mpBloc = messageElement.querySelector(JVC_SEL.messageMpBloc);
            addAuthorButtons(mpBloc, author, messageOptions.optionBoucledUseJvarchive);
        }
        return false;
    }

    function createJvChatBlacklistButton(messageElement, authorElement, author) {
        let isSelf = messageElement.querySelector('span.picto-msg-croix, .messageUser__action--delete, .messageUser__action[title*="Supprimer"]');
        if (isSelf) return;

        let dbcBlacklistButton = buildDeboucledBlacklistButton(author, () => handleBlacklistedAuthor(messageElement, authorElement, author));
        dbcBlacklistButton.classList.toggle('jvchat-picto', true);

        let jvchatTooltip = messageElement.querySelector('.jvchat-tooltip');
        jvchatTooltip.prepend(dbcBlacklistButton);
    }

    function handleLiveMessage(messageElement, authorElement, topicLiveEvent) {
        const messageContent = messageElement.querySelector(JVC_SEL.messageContent);
        const author = authorElement.textContent.trim();
        const isSelf = userPseudo?.toLowerCase() === author.toLowerCase();

        if (getAuthorBlacklistMatches(author)?.length) {
            if (handleBlacklistedAuthor(messageElement, authorElement, author, topicLiveEvent)) {
                return; // si on a supprimé le message on se casse, plus rien à faire
            }
        }
        else {
            if (topicLiveEvent) {
                let optionShowJvcBlacklistButton = store.get(storage_optionShowJvcBlacklistButton, storage_optionShowJvcBlacklistButton_default);
                upgradeJvcBlacklistButton(messageElement, author, optionShowJvcBlacklistButton);
                let mpBloc = messageElement.querySelector(JVC_SEL.messageMpBloc);
                addAuthorButtons(mpBloc, author, messageOptions.optionBoucledUseJvarchive);
            }
            else {
                createJvChatBlacklistButton(messageElement, authorElement, author);
            }
        }

        handleMessageAssignTopicAuthor(author, authorElement);
        buildAuthorBadges(authorElement, author, messageOptions);

        if (messageOptions.optionEnhanceQuotations) {
            highlightSpecialAuthors(author, authorElement, isSelf);
            highlightQuotedAuthor(messageContent, messageElement);
            if (topicLiveEvent) enhanceBlockquotes(messageContent);
        }

        if (messageOptions.optionEnableDecensured && messageOptions.optionAutoDecryptMessages) handleLiveDecensuredMessage(messageElement, topicLiveEvent);

        if (!messageOptions.optionBlSubjectIgnoreMessages || isSelf) return;
        handleBlSubjectIgnoreMessages(messageElement);
    }

    async function handlePostLiveMessage(postMessageDetail) {
        const quoteMessages = findQuotedMessagesFromContent(postMessageDetail.messageContent);
        if (!quoteMessages?.length) return;

        const currentUrl = `${window.location.origin}${window.location.pathname}`;

        quoteMessages.forEach(qm => {
            const quotedMessageId = qm.quoteMessageElement.getAttribute('jvchat-id');
            const messageQuote = {
                userId: userId,
                quotedMessageId: quotedMessageId,
                quotedUsername: getAuthorFromMessageElem(qm.quoteMessageElement).toLowerCase(),
                quotedMessageUrl: `https://www.jeuxvideo.com/forums/message/${quotedMessageId}`,
                newMessageId: postMessageDetail.messageId,
                newMessageUsername: postMessageDetail.messageUsername?.toLowerCase() ?? 'anonymous',
                newMessageContent: getRawTypedMessage(postMessageDetail.messageContent),
                newMessageUrl: `https://www.jeuxvideo.com/forums/message/${postMessageDetail.messageId}`, //`${currentUrl}#post_${postMessageDetail.messageId}`,
                topicId: currentTopicId,
                topicUrl: currentUrl,
                topicTitle: getTopicTitle(),
                status: 'validated',
                lastUpdateDate: new Date()
            }
            sendMessageQuote(messageQuote);
        });
    }

    async function handleActivation() {
        hiddenMessages = 0;
        hiddenAuthorArray.clear();
        updateMessagesHeader();

        if (messageOptions.optionEnableDecensured && messageOptions.optionAutoDecryptMessages) {
            const decensuredMessages = await getDecensuredMessages(currentTopicId);
            if (!decensuredMessages.length) return;
            decensuredTopicMessagesUseCache = true;
        }
    }

    async function handleActivated() {
        if (messageOptions.optionEnableDecensured && messageOptions.optionAutoDecryptMessages) {
            setTimeout(() => {
                decensuredTopicMessagesUseCache = false;
                decensuredTopicMessagesCache = null;
            }, DECENSURED_CONFIG.INIT_DELAY);
        }
    }

    enableJvChatAndTopicLiveEvents(handleLiveMessage, handlePostLiveMessage, handleActivation, handleActivated);
}

async function handleLiveDecensuredMessage(messageElement, topicLiveEvent) {
    const topicId = getCurrentTopicId();
    if (!topicId) return;

    try {
        const messageId = topicLiveEvent ? getMessageId(messageElement) : messageElement.getAttribute('jvchat-id');
        if (!messageId) return;

        let decensuredMessage;
        if (decensuredTopicMessagesUseCache) {
            decensuredMessage = decensuredTopicMessagesCache.find(msg => msg.message_id === parseInt(messageId));
        }
        else {
            decensuredMessage = await getDecensuredSingleMessage(messageId);
        }
        if (!decensuredMessage) return;

        if (topicLiveEvent) {
            await processDecensuredMessage(messageElement, decensuredMessage);
        } else {
            await processJvChatDecensuredMessage(messageElement, decensuredMessage);
        }

    } catch (error) {
        logDecensuredError(error, 'handleLiveDecensuredMessage - Erreur lors du traitement d\'un message live');
    }
}

function enableJvChatAndTopicLiveEvents(newMessageCallback, postMessageCallback, activationCallback, activatedCallback) {
    // JvChat
    window.addEventListener('jvchat:newmessage', function (event) {
        const messageElement = document.querySelector(`.jvchat-message[jvchat-id="${event.detail.id}"]`);
        const authorElement = messageElement.querySelector('h5.jvchat-author');
        if (!authorElement) return;
        newMessageCallback(messageElement, authorElement);
    });
    window.addEventListener('jvchat:activation', function () {
        jvChatActive = true;
        activationCallback();
    });
    window.addEventListener('jvchat:activated', function () {
        jvChatActive = true;
        activatedCallback();
    });
    window.addEventListener('jvchat:postmessage', function (event) {
        if (!event.detail) return;
        const postedMessageDetail = { messageId: event.detail.id, messageContent: event.detail.content, messageUsername: event.detail.username };
        postMessageCallback(postedMessageDetail);
    });

    // TopicLive
    window.addEventListener('topiclive:newmessage', function (event) {
        const messageElement = jvcFindMessageById(event.detail.id);
        if (!messageElement) return;
        const authorElement = messageElement.querySelector(JVC_SEL.messageAuthor);
        if (!authorElement) return;
        newMessageCallback(messageElement, authorElement, event);
    });
}

function getParagraphChildren(element, allowBlockQuote = false) {
    if (!element?.children?.length) return [];
    const allowedTags = ['P', 'STRONG', 'U', 'I', 'EM', 'B'];
    if (allowBlockQuote) allowedTags.push('BLOCKQUOTE');
    return [...element.children].filter(c => allowedTags.includes(c.tagName) && c.textContent.trim() !== '');
}

function getMessageContentWithoutQuotes(messageElement) {
    let content = '';
    getParagraphChildren(messageElement).forEach(c => { content = `${content}\n${c.textContent}`; });
    return content.trim();
}

function buildNoelshackMiniUrl(noelshackUrl) {
    const matchRegex = new RegExp(/https:\/\/www\.noelshack\.com\/(\d+)-(\d+)-(\d+)-(.*)/, 'i');
    const replacement = 'https://image.noelshack.com/minis/$1/$2/$3/$4';
    return noelshackUrl.replace(matchRegex, replacement);
}

function buildNoelshackDirectUrl(noelshackUrl) {
    const matchRegex = new RegExp(/https:\/\/www\.noelshack\.com\/(\d+)-(\d+)-(\d+)-(.*)/, 'ig');
    const replacement = 'https://image.noelshack.com/fichiers/$1/$2/$3/$4';
    return noelshackUrl.replaceAll(matchRegex, replacement);
}

function fixMessageUrls(messageContent) {
    if (!messageContent) return;

    function parseElement(element, regex, replaceCallback) {
        getParagraphChildren(element).forEach(child => parseElement(child, regex, replaceCallback));

        const textChildren = getTextChildren(element);
        textChildren.forEach(textNode => {
            if (!textNode.textContent?.length || !textNode.parentElement) return;
            const newText = textNode.textContent?.replaceAll(regex, replaceCallback);
            if (textNode.textContent === newText) return;

            let newNode = document.createElement('a');
            textNode.parentElement.insertBefore(newNode, textNode);
            textNode.remove(); // Toujours remove avant de changer l'outerHTML pour éviter le bug avec Chrome
            newNode.outerHTML = newText;
        });
    }

    // On traite d'abord les images car c'est des urls aussi
    const imageUrlRegex = new RegExp(/\bhttps:[/.\w\s-]*\.(?:jpg|jpeg|gif|png|svg|bmp|tif|tiff)\b/, 'gi');
    parseElement(
        messageContent,
        imageUrlRegex,
        (m) => `<a href="${m}" target="_blank" class="xXx"><img class="img-shack" src="${buildNoelshackMiniUrl(m)}" alt="${m}" width="68" height="51"></a>`);

    // Puis on traite les urls normales
    const urlRegex = new RegExp(/\b(?:https?:\/\/)[\w.-]+(?:\.[\w.-]+)+[\w\-._~:/?#[\]@!$&'()*+,;=]+/, 'gi');
    parseElement(
        messageContent,
        urlRegex,
        (m) => `<a class="xXx" href="${m}" title="${m}" target="_blank">${m}</a>`);
    //replace noelshack direct link
    messageContent.querySelectorAll('a').forEach(anchor => {
        const href = anchor.getAttribute('href');
        if (href && href.match(/https:\/\/www\.noelshack\.com\/\d+-\d+-\d+-.*\..*/i)) {
            const newHref = buildNoelshackDirectUrl(href);
            anchor.setAttribute('href', newHref);
        }
    });
}

function embedTwitterLinks(messageContent) {
    if (!messageContent) return;

    const twitterDns = 'twitter.com';
    const newTwitterDns = 'x.com';

    // Replace all X links to Twitter. Otherwise widgets.js does not work in despite of ent.
    const newTwitterLinks = messageContent.querySelectorAll(`div > p > a[href*="${newTwitterDns}/"][href*="/status/"]`);
    if (newTwitterLinks?.length) {
        newTwitterLinks.forEach(link => {
            link.href = link.href.replace(newTwitterDns, twitterDns);
            link.title = link.title.replace(newTwitterDns, twitterDns);
            link.textContent = link.textContent.replace(newTwitterDns, twitterDns);
        });
    }

    const twitterLinks = messageContent.querySelectorAll(`div > p > a[href*="${twitterDns}/"][href*="/status/"]`);
    if (!twitterLinks?.length) return;

    const widjetUrl = `https://platform.${twitterDns}/widgets.js`;

    let currentTwitterScript = document.querySelector(`script[src="${widjetUrl}"]`);
    if (currentTwitterScript) currentTwitterScript.remove();

    twitterLinks.forEach(link => {
        if (link.closest(JVC_SEL.messageSignature) !== null || link.closest('.twitter-tweet') !== null) return;

        let tweetElement = document.createElement('blockquote');
        tweetElement.setAttribute('class', 'twitter-tweet');
        if (preferDarkTheme()) {
            tweetElement.setAttribute('data-theme', 'dark');
        }
        tweetElement.innerHTML = `<blockquote class="twitter-tweet"><a href="${link}"></a></blockquote>`;
        link.insertAdjacentElement('afterend', tweetElement);

        if (!currentTwitterScript) {
            currentTwitterScript = document.createElement('script');
            currentTwitterScript.setAttribute('src', widjetUrl);
            document.body.appendChild(currentTwitterScript);
        }
    });
}

function embedVocaroo(messageContent) {
    if (!messageContent) return;

    messageContent.querySelectorAll('a').forEach(a => {
        const url = a.href;
        const match = url.match(/^https:\/\/voca(?:roo\.com|\.ro)\/(?<id>.*)$/, 'i');
        if (!match) return;
        const iframe = document.createElement('iframe');
        iframe.width = 300;
        iframe.height = 60;
        iframe.frameBorder = 0;
        iframe.allow = 'autoplay';
        iframe.src = `https://vocaroo.com/embed/${match.groups.id}?autoplay=0`;
        a.insertAdjacentElement('afterend', iframe);
    });
}

function embedZupimages(messageContent) {
    if (!messageContent) return;

    messageContent.querySelectorAll('a').forEach(a => {
        const url = a.href;
        const match = url.match(/^https:\/\/(?:www\.)?zupimages\.net.*$/, 'i');
        if (!match) return;
        const img = document.createElement('img');
        img.src = url.replace('/viewer.php?id=', '/up/');
        img.alt = url;
        img.height = 60;
        a.innerHTML = '';
        a.append(img);
    });
}

function embedVideos(messageContent, selectorPrefix = 'div > p > ', maxWidth = 730, maxHeight = 700) {
    if (!messageContent) return;

    function createAndInsertVideo(anchor, videoUrl, type) {
        const video = document.createElement('video');
        video.controls = true;
        video.style = `width:100%; height:auto; max-width:${maxWidth}px; max-height:${maxHeight}px; display:block; margin:0 auto;`;

        const source = document.createElement('source');
        source.src = videoUrl;
        source.type = type;

        video.appendChild(source);
        anchor.insertAdjacentElement('afterend', video);
    }

    function createAndInsertIframe(anchor, videoUrl) {
        const iframe = document.createElement('iframe');
        iframe.src = videoUrl;
        iframe.frameBorder = '0';
        iframe.allowFullscreen = true;
        iframe.style = `width: 100%; height: auto; max-width: ${maxWidth}px; max-height: ${maxHeight}px; min-height: ${Math.min(maxHeight * 0.7, 500)}px; display: block; margin: 0px auto;`;
        anchor.insertAdjacentElement('afterend', iframe);
    }

    messageContent.querySelectorAll(`${selectorPrefix}a[href*="streamable.com"]`).forEach(a => {
        const url = a.href;
        const match = url.match(/^https:\/\/streamable\.com\/(?<id>.*)$/, 'i');
        if (!match) return;
        const videoUrl = `https://streamable.com/e/${match.groups.id}`;
        createAndInsertIframe(a, videoUrl);
    });

    messageContent.querySelectorAll(`${selectorPrefix}a[href*="webmshare.com"]`).forEach(a => {
        const url = a.href;
        const match = url.match(/https:\/\/webmshare\.com\/(?:play\/)?(?<id>[\w]+)/i);
        if (!match) return;
        const videoUrl = `https://s1.webmshare.com/${match.groups.id}.webm`;
        createAndInsertVideo(a, videoUrl, 'video/webm');
    });

    messageContent.querySelectorAll(`${selectorPrefix}a[href*=".mp4"]`).forEach(a => {
        createAndInsertVideo(a, a.href, 'video/mp4');
    });

    messageContent.querySelectorAll(`${selectorPrefix}a[href*=".webm"]`).forEach(a => {
        createAndInsertVideo(a, a.href, 'video/webm');
    });
}

function embedYoutube(messageContent) {
    if (!messageContent) return;

    messageContent.querySelectorAll('div > p > a').forEach(a => {
        const url = a.href;
        const regex = /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?:\S*?t=(\d+))?/i;
        const match = url.match(regex);
        if (!match) return;

        const liteYoutube = document.createElement('lite-youtube');
        liteYoutube.setAttribute('videoid', match[1]);
        if (match[2]) { // If the 't' parameter exists
            liteYoutube.setAttribute('params', `start=${match[2]}`);
        }
        a.insertAdjacentElement('afterend', liteYoutube);
    });
}

function handleLongMessages(allMessages) {
    allMessages.forEach(m => {
        const txtMsg = m.querySelector(JVC_SEL.messageContent);
        if (!txtMsg) return;

        let blockquote = txtMsg.querySelector('.deboucled-blacklisted-blockquote') ?? txtMsg.querySelector(`blockquote.blockquote-jv, blockquote.message__blockquote`);
        if (blockquote && txtMsg.contains(blockquote)) {
            blockquote.parentElement.removeChild(blockquote); // on vire les citations le temps de créer le wrapper
        }
        else {
            blockquote = null;
        }

        const messageWrapper = document.createElement('span'); // wrapper pour le contenu du message
        messageWrapper.className = 'deboucled-message-content-wrapper';
        while (txtMsg.childNodes.length > 0) messageWrapper.appendChild(txtMsg.childNodes[0]);

        txtMsg.appendChild(messageWrapper);

        if (blockquote) messageWrapper.insertAdjacentElement('beforebegin', blockquote); // on réinsère les citations au début
    });

    const saveconsolelog = console.log;
    console.log = function () { };

    new ShowMore('.deboucled-message-content-wrapper', {
        /*
        regex: {
            newLine: {
                match: null, // /(\r\n|\n|\r)/gm,
                replace: ""
            },
            space: {
                match: null, // /\s\s+/gm,
                replace: " "
            },
            br: {
                match: null, // /<br\s*\/?>/gim,
                replace: ""
            },
            html: {
                match: null, // /(<((?!b|\/b|!strong|\/strong)[^>]+)>)/gi,
                replace: ""
            }
        },
        */
        config: {
            type: 'text',
            element: 'div',
            limit: 1000,
            more: '→ lire la suite',
            less: '← réduire'
        }
    });

    console.log = saveconsolelog;
}

function handleQuotedAuthorBlacklist(messageContent) {
    if (!messageContent) return;

    const authorElements = [...messageContent.querySelectorAll('a.deboucled-highlighted:not(.self)')];
    if (!authorElements.length) return;

    authorElements.forEach(e => {
        const containerBlockquote = e.parentElement.parentElement;
        if (!containerBlockquote || containerBlockquote.classList.contains('deboucled-blockquote-container')) return;

        const author = e.textContent.trim().toLowerCase();
        if (!author?.length) return;

        const isSelf = userPseudo?.toLowerCase() === author.toLowerCase();
        const authorBlacklistedMatch = getAuthorBlacklistMatches(author, isSelf);
        if (!authorBlacklistedMatch?.length) return;

        e.classList.toggle('deboucled-blacklisted', true);
        hideMessageContent(e.parentElement, 'deboucled-blacklisted-blockquote');
    });
}

function findQuotedMessagesFromContent(messageContent) {
    const regex = new RegExp(/>\sLe\s(?<date>.*)\sà\s(?<hour>[0-9]+:[0-9]+:[0-9]+)\s(?<username>.*)\sa\sécrit\s:/, 'gmi');
    const matches = [...messageContent.matchAll(regex)];
    if (!matches.length) return;

    const quotedMessages = matches.map(m => {
        return {
            quoteDate: m.groups?.date?.trim(),
            quoteHour: m.groups?.hour?.trim(),
            quoteUsername: m.groups?.username?.trim()
        };
    });

    quotedMessages.forEach(qm => {
        const messagesFromAuthor = [...document.querySelectorAll('.jvchat-author')].filter(e => e.textContent?.trim()?.toLowerCase() === qm.quoteUsername.toLowerCase());
        if (!messagesFromAuthor.length) return;
        const messageMatch = messagesFromAuthor.find(m => {
            const mDate = m.parentElement.querySelector('.jvchat-date');
            return (mDate.getAttribute('to-quote') === `${qm.quoteDate} à ${qm.quoteHour}`);
        });
        if (!messageMatch) return;
        qm.quoteMessageElement = messageMatch.parentElement.parentElement.parentElement;
    });

    return quotedMessages.filter(qm => qm.quoteMessageElement);
}

// TODO : Refacto cette satanerie
function highlightQuotedAuthor(messageContent, messageElement) {
    if (!messageContent) return;

    let currentUserPseudo = userPseudo ?? store.get(storage_lastUsedPseudo, storage_lastUsedPseudo_default);
    currentUserPseudo = currentUserPseudo?.toLowerCase();

    const isSelf = (match) => (currentUserPseudo?.length && (match === currentUserPseudo || match === `@${currentUserPseudo}`));
    const getProfilMatch = (match) => match?.startsWith('@') ? match.substring(1) : match;
    function buildProfilHighlightAnchor(match, self = '') {
        const profilMatch = getProfilMatch(match);
        return `<a class="deboucled-highlighted${self}" href="/profil/${profilMatch.toLowerCase()}?mode=infos" target="_blank" title="Voir le profil de ${profilMatch}">${match}</a>`;
    }

    function replaceAllTextQuotes(element, containerElement, regex, replaceCallback, prepareCallback, depth = 0) {
        getParagraphChildren(element, true).forEach(child => {
            if (['P', 'BLOCKQUOTE'].includes(child.tagName)) depth++;
            replaceAllTextQuotes(child, containerElement, regex, replaceCallback, prepareCallback, depth);
        });
        const textChildren = getTextChildren(element);
        textChildren.forEach(textNode => {
            if (!textNode.textContent?.length || !textNode.parentElement) return;
            if (prepareCallback) prepareCallback(textNode);

            const newContent = textNode.textContent?.replaceAll(regex, replaceCallback);
            if (textNode.textContent === newContent) return; // si on a rien à modifier on se casse

            if (depth <= 2 && containerElement) containerElement.classList.toggle('deboucled-message-quoted', true);

            let newNode = document.createElement('a');
            textNode.parentElement.insertBefore(newNode, textNode);
            textNode.remove(); // Toujours remove avant de changer l'outerHTML pour éviter le bug avec Chrome
            newNode.outerHTML = newContent;
        });
    }

    // On met en surbrillance grise tous les pseudos cités avec l'@arobase (sauf le compte de l'utilisateur)
    const allowedPseudo = '[\\w\\-_\\[\\]]'; // lettres & chiffres & -_[]
    const quotedAtAuthorsRegex = new RegExp(`\\B@${allowedPseudo}+`, 'gi');
    replaceAllTextQuotes(
        messageContent,
        undefined,
        quotedAtAuthorsRegex,
        (match) => isSelf(match.toLowerCase()) ? match : buildProfilHighlightAnchor(match));

    // On met en surbrillance grise tous les pseudos cités avec le bouton "standard" (sauf le compte de l'utilisateur)
    const quotedAuthorsFullRegex = new RegExp(`(?!le\\s[0-9]{1,2}\\s[a-zéùû]{3,10}\\s[0-9]{4}\\sà\\s[0-9]{2}:[0-9]{2}:[0-9]{2}\\s:)(?<author>${allowedPseudo}+)(?=\\sa\\sécrit\\s:)`, 'gi');
    const quotedAuthorsPartRegex = new RegExp(/le\s[0-9]{1,2}\s[a-zéùû]{3,10}\s[0-9]{4}\sà\s[0-9]{2}:[0-9]{2}:[0-9]{2}\s(?!:)/, 'gi');
    replaceAllTextQuotes(
        messageContent,
        undefined,
        quotedAuthorsFullRegex,
        (match) => isSelf(match.toLowerCase()) ? match : buildProfilHighlightAnchor(match),
        (n) => {
            const nodeContent = removeDoubleSpaces(n.textContent);
            // S'il s'agit d'une citation où le pseudo est en html on vire le html et on fusionne le texte
            if (!nodeContent.match(quotedAuthorsFullRegex) && nodeContent.match(quotedAuthorsPartRegex)) {
                n.textContent = `${nodeContent}${n.nextSibling?.textContent}${n.nextSibling?.nextSibling?.textContent}`;
                n.nextSibling?.nextSibling?.remove();
                n.nextSibling?.remove();
            }
        });

    if (currentUserPseudo?.length) {
        // On met en surbrillance verte les citations du compte de l'utilisateur avec ou sans @arobase
        const selfPseudo = escapeRegexPatterns(currentUserPseudo);
        const quotedSelfRegex = new RegExp(`\\B@${selfPseudo}\\b|(?<!\\w|@)${selfPseudo}\\b`, 'gi');
        replaceAllTextQuotes(
            messageContent,
            messageElement,
            quotedSelfRegex,
            (match) => buildProfilHighlightAnchor(match, ' self'),
            (n) => {
                if (['STRONG', 'B', 'I', 'EM', 'U'].includes(n.parentElement?.tagName) &&
                    n.parentElement.textContent.match(quotedSelfRegex)) {
                    n.parentElement.outerHTML = n.parentElement.textContent;
                }
            });
    }
}

function handleMessageAssignTopicAuthor(author, authorElement) {
    if (currentTopicId && topicAuthorMap.has(currentTopicId) && author?.toLowerCase() === topicAuthorMap.get(currentTopicId)) {
        let crownElem = document.createElement('span');
        crownElem.className = 'deboucled-crown-logo';
        crownElem.title = 'Auteur du topic';
        authorElement.prepend(crownElem);
    }
}

function highlightSpecialAuthors(author, authorElement, isSelf) {
    if (deboucledPseudos.includes(author?.toLowerCase()) || isSelf) {
        authorElement.classList.toggle('deboucled-randomax-pseudo', true);
    }
}

function fixMessageJvCare(messageElement) {
    const avatar = messageElement.querySelector(JVC_SEL.messageAvatar);
    if (avatar && avatar.hasAttribute('data-src') && avatar.hasAttribute('src')) {
        avatar.setAttribute('src', avatar.getAttribute('data-src'));
        avatar.removeAttribute('data-src');
    }
    messageElement.querySelectorAll('.JvCare').forEach(function (m) {
        let anchor = document.createElement('a');
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('href', decryptJvCare(m.getAttribute('class')));
        anchor.className = m.className.split(' ').splice(2).join(' ');
        anchor.innerHTML = m.innerHTML;
        m.outerHTML = anchor.outerHTML;
    });
    return messageElement;
}

async function enhanceBlockquotes(messageContent) {
    const bqContainers = messageContent.querySelectorAll('blockquote > blockquote');
    if (!bqContainers?.length) return; // ne concerne que les citations imbriquées

    function toggleQuoteDisplay(btn, index) {
        let nextBq = btn.parentNode.nextSibling;
        btn.classList.toggle('opened');
        const isOpened = btn.classList.contains('opened');
        nextBq.style.display = isOpened ? 'block' : 'none';
        btn.textContent = isOpened ? 'fermer' : 'ouvrir';
        btn.setAttribute('blockquote-number', `(${index})`);
    }

    function createBlockquoteButton(index) {
        let btn = document.createElement('button');
        btn.className = 'btn deboucled-blockquote-button';
        btn.textContent = 'ouvrir';
        btn.setAttribute('blockquote-number', `(${index})`);
        btn.onclick = () => toggleQuoteDisplay(btn, index);
        return btn;
    }

    bqContainers.forEach((e) => e.classList.add('deboucled-blockquote-container'));

    const blockquotes = messageContent.querySelectorAll(JVC_SEL.messageBlockquote);
    blockquotes.forEach((bq) => {
        if (bq.parentNode.parentNode.classList.contains('bloc-contenu') || bq.parentNode.parentNode.classList.contains('messageUser__main')) return;
        bq.style.display = 'none';
        let numberNestedBq = bq.querySelectorAll('blockquote').length;
        const blockquoteButton = createBlockquoteButton(numberNestedBq + 1);
        if (!bq.previousElementSibling) bq.parentElement.prepend(document.createElement('p'));
        if (bq.previousElementSibling) bq.previousElementSibling.append(blockquoteButton);
    });


    let nestedQuotes = await awaitElements(messageContent, '.nested-quote-toggle-box');
    nestedQuotes.forEach((e) => e.remove());
}

/*
function getLocationMessageId() {
    const locationHash = window.location.hash;
    if (!locationHash?.length) return;

    const reg = new RegExp(/^#post_(?<id>[0-9]+)$/);
    const match = locationHash.match(reg);
    if (!match) return;
    
    return parseInt(match.groups?.id);
}
*/

async function setHdAvatars() {
    const avatars = document.querySelectorAll('img.user-avatar-msg, img.avatar__image');
    avatars.forEach(img => {
        img.src = img.src.replace('/avatar-sm/', '/avatar-md/');
        if (img.getAttribute('data-src')) {
            const newUrl = img.getAttribute('data-src').replace('/avatar-sm/', '/avatar-md/');
            img.removeAttribute('data-src');
            img.src = newUrl;
        }
    });
}

// ===================== Forum Message Reactions =====================

function renderForumReactionsBar(barEl, reactions) {
    // Préserver le bouton add
    const existingAddBtn = barEl.querySelector('.deboucled-forum-reaction-add-btn');
    barEl.innerHTML = '';
    barEl.style.display = 'flex';
    const currentUser = userPseudo?.toLowerCase();

    if (reactions?.length) {
        for (const reaction of reactions) {
            const badge = document.createElement('button');
            badge.className = 'deboucled-forum-reaction-badge';
            const isOwn = currentUser && reaction.usernames.map(u => u.toLowerCase()).includes(currentUser);
            if (isOwn) badge.classList.add('own-reaction');

            const sticker = forumReactionStickerMap.get(reaction.emoji);
            if (sticker) {
                const img = document.createElement('img');
                img.src = sticker.url;
                img.alt = sticker.label;
                img.className = 'deboucled-forum-reaction-sticker-img';
                badge.appendChild(img);
                badge.classList.add('sticker-badge');
            } else {
                badge.appendChild(document.createTextNode(reaction.emoji));
            }
            badge.appendChild(document.createTextNode(` ${reaction.count}`));
            badge.title = reaction.usernames.join(', ');

            const messageId = barEl.dataset.messageId;
            badge.onclick = (e) => {
                e.stopPropagation();
                handleForumReactionClick(messageId, reaction.emoji);
            };
            barEl.appendChild(badge);
        }
    }

    // Réinjecter le bouton add
    if (existingAddBtn) barEl.appendChild(existingAddBtn);
}

function toggleForumReactionPicker(messageElement, messageId) {
    const existingPicker = document.querySelector('.deboucled-forum-reaction-picker');
    if (existingPicker) {
        existingPicker.remove();
        if (existingPicker.dataset.messageId === String(messageId)) return;
    }

    const picker = document.createElement('div');
    picker.className = `deboucled-forum-reaction-picker${preferDarkTheme() ? ' dark-theme' : ''}`;
    picker.dataset.messageId = messageId;

    // Section emojis
    const emojiSection = document.createElement('div');
    emojiSection.className = 'deboucled-forum-reaction-picker-section';
    for (const emoji of forumReactionEmojis) {
        const btn = document.createElement('button');
        btn.className = 'deboucled-forum-reaction-picker-emoji';
        btn.textContent = emoji;
        btn.onclick = (e) => {
            e.stopPropagation();
            handleForumReactionClick(messageId, emoji);
            picker.remove();
        };
        emojiSection.appendChild(btn);
    }
    picker.appendChild(emojiSection);

    // Séparateur + Section stickers
    if (forumReactionStickers.length > 0) {
        const separator = document.createElement('div');
        separator.className = 'deboucled-forum-reaction-picker-separator';
        picker.appendChild(separator);

        const stickerSection = document.createElement('div');
        stickerSection.className = 'deboucled-forum-reaction-picker-section deboucled-forum-reaction-picker-stickers';
        for (const sticker of forumReactionStickers) {
            const btn = document.createElement('button');
            btn.className = 'deboucled-forum-reaction-picker-sticker';
            btn.title = sticker.label;
            const img = document.createElement('img');
            img.src = sticker.url;
            img.alt = sticker.label;
            img.loading = 'lazy';
            btn.appendChild(img);
            btn.onclick = (e) => {
                e.stopPropagation();
                handleForumReactionClick(messageId, sticker.code);
                picker.remove();
            };
            stickerSection.appendChild(btn);
        }
        picker.appendChild(stickerSection);
    }

    document.body.appendChild(picker);

    // Positionner en fixed par rapport au bouton
    const addBtn = messageElement.querySelector('.deboucled-forum-reaction-add-btn');
    const btnRect = addBtn ? addBtn.getBoundingClientRect() : messageElement.getBoundingClientRect();
    const pickerHeight = picker.offsetHeight;
    const pickerWidth = picker.offsetWidth;
    const spaceAbove = btnRect.top;

    let left = btnRect.right - pickerWidth;
    if (left < 4) left = 4;
    if (left + pickerWidth > window.innerWidth - 4) left = window.innerWidth - pickerWidth - 4;

    let top;
    if (spaceAbove >= pickerHeight + 8) {
        top = btnRect.top - pickerHeight - 4;
    } else {
        top = btnRect.bottom + 4;
    }

    picker.style.position = 'fixed';
    picker.style.left = `${left}px`;
    picker.style.top = `${top}px`;

    const closePicker = (e) => {
        if (!picker.contains(e.target)) {
            picker.remove();
            document.removeEventListener('click', closePicker);
        }
    };
    setTimeout(() => document.addEventListener('click', closePicker), 0);
}

async function handleForumReactionClick(messageId, emoji) {
    const result = await toggleForumReaction(messageId, emoji);
    if (!result) return;

    // Refresh reactions for this message
    const barEl = document.querySelector(`.deboucled-forum-reactions-bar[data-message-id="${messageId}"]`);
    if (!barEl) return;

    const res = await gmXhr({
        method: 'GET',
        url: `${apiMessageReactionsUrl}/${messageId}`,
        timeout: 5000,
        onerror: () => { }
    });
    if (res?.status === 200) {
        const reactions = JSON.parse(res.responseText);
        renderForumReactionsBar(barEl, reactions);
    }
}

function updateForumReactionsTheme() {
    const isDark = preferDarkTheme();
    document.querySelectorAll('.deboucled-forum-reactions-bar').forEach(bar => {
        bar.classList.toggle('dark-theme', isDark);
    });
}

function getForumReactionMessageId(messageElement) {
    if (!messageElement) return null;
    const direct = messageElement.getAttribute('data-id');
    if (direct) return direct;
    // New JVC DOM: id="message-<id>" on the .messageUser node or its parent wrapper
    const idHolder = messageElement.id ? messageElement : messageElement.closest('[id^="message-"]');
    const m = idHolder?.id?.match(/^message-?(\d+)$/);
    return m ? m[1] : null;
}

function attachForumReactionUI(messageElement) {
    const messageId = getForumReactionMessageId(messageElement);
    if (!messageId) return;
    if (messageElement.querySelector('.deboucled-forum-reaction-add-btn')) return;

    // Barre de réactions sous le message. Ancien DOM : .conteneur-message ;
    // nouveau DOM (avril 2026) : .messageUser__main / .messageUser__card.
    const conteneurMessage = messageElement.querySelector('.conteneur-message')
        || messageElement.querySelector('.messageUser__main')
        || messageElement.querySelector('.messageUser__card')
        || messageElement;
    if (!conteneurMessage) return;

    const reactionsBar = document.createElement('div');
    reactionsBar.className = `deboucled-forum-reactions-bar${preferDarkTheme() ? ' dark-theme' : ''}`;
    reactionsBar.dataset.messageId = messageId;

    // Bouton "ajouter réaction" Slack-style (toujours visible)
    const addBtn = document.createElement('button');
    addBtn.className = 'deboucled-forum-reaction-add-btn';
    addBtn.title = 'Ajouter une réaction';
    addBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>`;
    addBtn.onclick = (e) => {
        e.stopPropagation();
        e.preventDefault();
        toggleForumReactionPicker(messageElement, messageId);
    };
    reactionsBar.appendChild(addBtn);

    conteneurMessage.appendChild(reactionsBar);
}

async function initForumReactions(allMessages) {
    if (!userPseudo?.length || !userId) return;
    if (forumReactionEmojis.length === 0) {
        await loadForumReactionConfig();
    }
    if (forumReactionEmojis.length === 0) return;

    const messageIds = [];
    for (const msg of allMessages) {
        attachForumReactionUI(msg);
        const id = getForumReactionMessageId(msg);
        if (id) messageIds.push(Number(id));
    }

    if (messageIds.length === 0) return;

    // Charger les réactions en bulk
    const grouped = await getForumReactionsBulk(messageIds);
    for (const [msgId, reactions] of Object.entries(grouped)) {
        const barEl = document.querySelector(`.deboucled-forum-reactions-bar[data-message-id="${msgId}"]`);
        if (barEl) renderForumReactionsBar(barEl, reactions);
    }
}
