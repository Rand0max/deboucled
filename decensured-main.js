///////////////////////////////////////////////////////////////////////////////////////
// DECENSURED MAIN
///////////////////////////////////////////////////////////////////////////////////////

async function initDecensuredPing() {
    if (!getCurrentUserPseudo()) return;

    await pingDecensuredApi();

    if (decensuredPingTimer) {
        clearInterval(decensuredPingTimer);
        decensuredPingTimer = null;
    }

    decensuredPingTimer = setInterval(() => {
        pingDecensuredApi().catch(err => logDecensuredError(err, 'initializeDecensured - Erreur ping timer'));
    }, DECENSURED_CONFIG.PING_INTERVAL);
}

async function initDecensured() {
    if (decensuredInitialized) {
        return;
    }

    if (!decensuredFeatureEnabled) {
        // D'ordinaire branché par le widget, cet écouteur sert aussi au thème des réactions du forum
        setupThemeToggleListener();
        return;
    }

    if (!await getDecensuredOption(storage_optionEnableDecensured, storage_optionEnableDecensured_default)) {
        return;
    }

    decensuredInitialized = true;

    initDecensuredPing();

    buildDecensuredMessagesUI();
    buildDecensuredTopicsUI();

    setTimeout(() => {
        buildDecensuredTopicsUI();
    }, 1500);

    createDecensuredUsersHeader();
    toggleDecensuredUsersCountDisplay();
    startDecensuredUsersMonitoring();

    toggleDecensuredFloatingWidget();

    debouncedHighlightDecensuredTopics();
    setupDynamicTopicHighlighting();

    await checkAndProcessNewTopic();

    const currentPage = getCurrentPageType(window.location.pathname);
    if (currentPage === 'singlemessage') {
        await decryptMessages();
    }
}
