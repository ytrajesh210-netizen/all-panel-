package com.pocketdeck.app.ui.screens.apphub

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.pocketdeck.app.data.model.AppTier
import com.pocketdeck.app.data.model.SavedWebsite

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppHubScreen(
    viewModel: AppHubViewModel,
    onOpenWebsite: (SavedWebsite) -> Unit,
    modifier: Modifier = Modifier
) {
    val websites by viewModel.websites.collectAsStateWithLifecycle()
    val isSyncing by viewModel.isSyncing.collectAsStateWithLifecycle()
    val syncNotice by viewModel.syncNotice.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(syncNotice) {
        val message = syncNotice ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(message)
        viewModel.clearSyncNotice()
    }

    var searchQuery by remember { mutableStateOf("") }
    var showAddDialog by remember { mutableStateOf(false) }
    var sitePendingDelete by remember { mutableStateOf<SavedWebsite?>(null) }

    val filteredWebsites = remember(websites, searchQuery) {
        val q = searchQuery.trim().lowercase()
        if (q.isEmpty()) websites else websites.filter {
            it.name.lowercase().contains(q) || it.domainLabel.lowercase().contains(q)
        }
    }

    val freeApps = remember(filteredWebsites) {
        filteredWebsites.filter { it.tier == AppTier.FREE }
    }
    val paidApps = remember(filteredWebsites) {
        filteredWebsites.filter { it.tier == AppTier.PAID }
    }

    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
        topBar = {
            CenterAlignedTopAppBar(
                title = {
                    Text(
                        text = "Apps Hub",
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.SemiBold)
                    )
                },
                actions = {
                    if (websites.size < 4) {
                        IconButton(onClick = { viewModel.restoreStarters() }) {
                            Icon(
                                imageVector = Icons.Rounded.Refresh,
                                contentDescription = "Restore starter apps"
                            )
                        }
                    }
                    IconButton(
                        onClick = { viewModel.refreshCatalog() },
                        enabled = !isSyncing
                    ) {
                        if (isSyncing) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Rounded.Sync,
                                contentDescription = "Sync latest apps"
                            )
                        }
                    }
                    IconButton(onClick = { showAddDialog = true }) {
                        Icon(
                            imageVector = Icons.Rounded.Add,
                            contentDescription = "Add Website"
                        )
                    }
                },
                colors = TopAppBarDefaults.centerAlignedTopAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        }
    ) { innerPadding ->
        LazyVerticalGrid(
            columns = GridCells.Fixed(4),
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            item(span = { GridItemSpan(4) }) {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    placeholder = {
                        Text(
                            text = "Search apps & utilities...",
                            style = MaterialTheme.typography.bodyMedium
                        )
                    },
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Rounded.Search,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = { searchQuery = "" }) {
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "Clear search"
                                )
                            }
                        }
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            item(span = { GridItemSpan(4) }) {
                SectionHeaderRow(
                    badgeText = "FREE",
                    badgeBg = Color(0xFF064E3B),
                    badgeFg = Color(0xFF34D399),
                    title = "FREE APPS",
                    countLabel = "${freeApps.size} Apps"
                )
            }

            if (freeApps.isEmpty()) {
                item(span = { GridItemSpan(4) }) {
                    EmptyTierMessage(
                        message = "No free apps match. Tap + to add a website.",
                        onAddClick = { showAddDialog = true }
                    )
                }
            } else {
                items(items = freeApps, key = { it.id }) { site ->
                    AppLauncherTile(
                        website = site,
                        onClick = { onOpenWebsite(site) },
                        onRequestDelete = { sitePendingDelete = site }
                    )
                }
            }

            item(span = { GridItemSpan(4) }) {
                Spacer(modifier = Modifier.height(4.dp))
                SectionHeaderRow(
                    badgeText = "PAID APPS",
                    badgeBg = Color(0xFF2E1065),
                    badgeFg = Color(0xFFC4B5FD),
                    title = "PREMIUM UTILITIES",
                    countLabel = "${paidApps.size} Apps"
                )
            }

            if (paidApps.isEmpty()) {
                item(span = { GridItemSpan(4) }) {
                    EmptyTierMessage(
                        message = "No paid apps added yet.",
                        onAddClick = { showAddDialog = true }
                    )
                }
            } else {
                items(items = paidApps, key = { it.id }) { site ->
                    AppLauncherTile(
                        website = site,
                        onClick = { onOpenWebsite(site) },
                        onRequestDelete = { sitePendingDelete = site }
                    )
                }
            }
        }
    }

    if (showAddDialog) {
        AddWebsiteDialog(
            onDismiss = { showAddDialog = false },
            onSave = { name, url, tier ->
                viewModel.addWebsite(name = name, url = url, tier = tier)
                showAddDialog = false
            }
        )
    }

    sitePendingDelete?.let { site ->
        AlertDialog(
            onDismissRequest = { sitePendingDelete = null },
            title = { Text("Remove ${site.name}?") },
            text = {
                Text("This removes ${site.domainLabel} from your Apps Hub.")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.removeWebsite(site.id)
                        sitePendingDelete = null
                    }
                ) {
                    Text("Remove", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { sitePendingDelete = null }) {
                    Text("Cancel")
                }
            }
        )
    }
}

@Composable
private fun SectionHeaderRow(
    badgeText: String,
    badgeBg: Color,
    badgeFg: Color,
    title: String,
    countLabel: String
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                color = badgeBg,
                shape = RoundedCornerShape(6.dp)
            ) {
                Text(
                    text = badgeText,
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.Bold,
                        fontSize = 10.sp
                    ),
                    color = badgeFg,
                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                )
            }
            Text(
                text = title,
                style = MaterialTheme.typography.labelMedium.copy(
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 0.6.sp
                ),
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Text(
            text = countLabel,
            style = MaterialTheme.typography.labelMedium,
            color = Color(0xFF10B981)
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun AppLauncherTile(
    website: SavedWebsite,
    onClick: () -> Unit,
    onRequestDelete: () -> Unit
) {
    var menuExpanded by remember { mutableStateOf(false) }
    val badgeColor = Color(website.accentHex)
    val isFree = website.tier == AppTier.FREE

    Box {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .combinedClickable(
                    onClick = onClick,
                    onLongClick = { menuExpanded = true }
                )
                .padding(vertical = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier.size(60.dp),
                contentAlignment = Alignment.Center
            ) {
                Surface(
                    modifier = Modifier.size(56.dp),
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(badgeColor.copy(alpha = 0.14f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = website.badgeInitial,
                            style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                            color = badgeColor
                        )
                    }
                }

                Surface(
                    modifier = Modifier.align(Alignment.TopEnd),
                    color = if (isFree) Color(0xFF10B981) else Color(0xFF7C3AED),
                    shape = RoundedCornerShape(6.dp)
                ) {
                    Text(
                        text = if (isFree) "FREE" else "PAID",
                        fontSize = 8.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                        lineHeight = 10.sp,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            Text(
                text = website.name,
                style = MaterialTheme.typography.labelMedium.copy(fontSize = 11.sp),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center
            )
        }

        DropdownMenu(
            expanded = menuExpanded,
            onDismissRequest = { menuExpanded = false }
        ) {
            DropdownMenuItem(
                text = { Text("Open") },
                onClick = {
                    menuExpanded = false
                    onClick()
                }
            )
            DropdownMenuItem(
                text = {
                    Text(
                        text = "Remove",
                        color = MaterialTheme.colorScheme.error
                    )
                },
                leadingIcon = {
                    Icon(
                        imageVector = Icons.Rounded.DeleteOutline,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.error
                    )
                },
                onClick = {
                    menuExpanded = false
                    onRequestDelete()
                }
            )
        }
    }
}

@Composable
private fun EmptyTierMessage(
    message: String,
    onAddClick: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f)
            )
            TextButton(onClick = onAddClick) {
                Text("Add")
            }
        }
    }
}

@Composable
private fun AddWebsiteDialog(
    onDismiss: () -> Unit,
    onSave: (name: String, url: String, tier: AppTier) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var selectedTier by remember { mutableStateOf(AppTier.FREE) }
    var urlError by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add Website") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Website Name") },
                    placeholder = { Text("e.g. Hacker News") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = url,
                    onValueChange = {
                        url = it
                        urlError = null
                    },
                    label = { Text("Website URL") },
                    placeholder = { Text("news.ycombinator.com") },
                    supportingText = {
                        Text(urlError ?: "https:// is added automatically if omitted")
                    },
                    isError = urlError != null,
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "App Section",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        AppTier.entries.forEachIndexed { index, tier ->
                            SegmentedButton(
                                selected = selectedTier == tier,
                                onClick = { selectedTier = tier },
                                shape = SegmentedButtonDefaults.itemShape(
                                    index = index,
                                    count = AppTier.entries.size
                                )
                            ) {
                                Text(if (tier == AppTier.FREE) "Free App" else "Paid App")
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val trimmedUrl = url.trim()
                    if (trimmedUrl.isEmpty() || !trimmedUrl.contains(".")) {
                        urlError = "Enter a valid website address"
                        return@Button
                    }
                    onSave(name.ifBlank { trimmedUrl }, trimmedUrl, selectedTier)
                }
            ) {
                Text("Save")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}
