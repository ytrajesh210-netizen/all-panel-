package com.pocketdeck.app.ui.screens.game

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlin.math.abs

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MiniGameScreen(
    viewModel: MiniGameViewModel,
    modifier: Modifier = Modifier
) {
    val gameState by viewModel.gameState.collectAsStateWithLifecycle()
    val highScore by viewModel.highScore.collectAsStateWithLifecycle()

    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = "2048 Puzzle",
                            style = MaterialTheme.typography.titleLarge
                        )
                        Text(
                            text = "Swipe or use controls to merge tiles",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                },
                actions = {
                    OutlinedButton(
                        onClick = { viewModel.restart() },
                        modifier = Modifier.padding(end = 8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Restart")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                ScoreMetricCard(
                    label = "Score",
                    value = gameState.score,
                    highlight = true,
                    modifier = Modifier.weight(1f)
                )
                ScoreMetricCard(
                    label = "High Score",
                    value = maxOf(highScore, gameState.score),
                    highlight = false,
                    modifier = Modifier.weight(1f)
                )
            }

            GameBoard2048(
                board = gameState.board,
                onSwipe = { direction -> viewModel.swipe(direction) }
            )

            DirectionalControlsPad(
                onMove = { direction -> viewModel.swipe(direction) }
            )

            Spacer(modifier = Modifier.height(8.dp))
        }
    }

    if (gameState.showWinDialog) {
        AlertDialog(
            onDismissRequest = { viewModel.keepPlaying() },
            title = { Text("You reached 2048!") },
            text = { Text("Score: ${gameState.score}. Keep pushing for a higher tile or start a fresh board.") },
            confirmButton = {
                Button(onClick = { viewModel.keepPlaying() }) {
                    Text("Keep Playing")
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.restart() }) {
                    Text("New Game")
                }
            }
        )
    } else if (gameState.isGameOver) {
        AlertDialog(
            onDismissRequest = { },
            title = { Text("Game Over") },
            text = { Text("No more moves remaining. Final score: ${gameState.score}.") },
            confirmButton = {
                Button(onClick = { viewModel.restart() }) {
                    Text("Play Again")
                }
            }
        )
    }
}

@Composable
private fun ScoreMetricCard(
    label: String,
    value: Int,
    highlight: Boolean,
    modifier: Modifier = Modifier
) {
    Card(
        modifier = modifier,
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (highlight) {
                MaterialTheme.colorScheme.primaryContainer
            } else {
                MaterialTheme.colorScheme.surface
            }
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp)
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = if (highlight) {
                    MaterialTheme.colorScheme.onPrimaryContainer
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                }
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = value.toString(),
                style = MaterialTheme.typography.headlineMedium,
                color = if (highlight) {
                    MaterialTheme.colorScheme.onPrimaryContainer
                } else {
                    MaterialTheme.colorScheme.onSurface
                }
            )
        }
    }
}

@Composable
private fun GameBoard2048(
    board: List<List<Int>>,
    onSwipe: (SwipeDirection) -> Unit
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(1f)
            .pointerInput(Unit) {
                var totalDragX = 0f
                var totalDragY = 0f
                var handledThisGesture = false

                detectDragGestures(
                    onDragStart = {
                        totalDragX = 0f
                        totalDragY = 0f
                        handledThisGesture = false
                    },
                    onDrag = { change, dragAmount ->
                        change.consume()
                        if (handledThisGesture) return@detectDragGestures
                        totalDragX += dragAmount.x
                        totalDragY += dragAmount.y
                        val threshold = 48f
                        if (abs(totalDragX) > threshold || abs(totalDragY) > threshold) {
                            handledThisGesture = true
                            if (abs(totalDragX) > abs(totalDragY)) {
                                onSwipe(if (totalDragX > 0f) SwipeDirection.RIGHT else SwipeDirection.LEFT)
                            } else {
                                onSwipe(if (totalDragY > 0f) SwipeDirection.DOWN else SwipeDirection.UP)
                            }
                        }
                    }
                )
            },
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surfaceVariant
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            for (r in 0 until 4) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    for (c in 0 until 4) {
                        TileCell(
                            value = board[r][c],
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxSize()
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TileCell(
    value: Int,
    modifier: Modifier = Modifier
) {
    val (targetBg, targetFg) = tileColors(value)
    val animatedBg by animateColorAsState(
        targetValue = targetBg,
        animationSpec = tween(durationMillis = 150),
        label = "tile_bg"
    )

    Box(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(animatedBg),
        contentAlignment = Alignment.Center
    ) {
        if (value > 0) {
            Text(
                text = value.toString(),
                fontSize = when {
                    value >= 1024 -> 22.sp
                    value >= 128 -> 26.sp
                    else -> 30.sp
                },
                fontWeight = FontWeight.Bold,
                color = targetFg
            )
        }
    }
}

@Composable
private fun tileColors(value: Int): Pair<Color, Color> {
    return when (value) {
        0 -> MaterialTheme.colorScheme.surface.copy(alpha = 0.6f) to Color.Transparent
        2 -> Color(0xFFEEF2F6) to Color(0xFF1E293B)
        4 -> Color(0xFFDBEAFE) to Color(0xFF1E3A8A)
        8 -> Color(0xFFFED7AA) to Color(0xFF7C2D12)
        16 -> Color(0xFFFDBA74) to Color(0xFF7C2D12)
        32 -> Color(0xFFFCA5A5) to Color(0xFF7F1D1D)
        64 -> Color(0xFFF87171) to Color(0xFFFFFFFF)
        128 -> Color(0xFFFDE047) to Color(0xFF713F12)
        256 -> Color(0xFFFACC15) to Color(0xFF713F12)
        512 -> Color(0xFF34D399) to Color(0xFF064E3B)
        1024 -> Color(0xFF2DD4BF) to Color(0xFF134E4A)
        else -> Color(0xFF1A56DB) to Color(0xFFFFFFFF)
    }
}

@Composable
private fun DirectionalControlsPad(
    onMove: (SwipeDirection) -> Unit
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        FilledTonalIconButton(
            onClick = { onMove(SwipeDirection.UP) },
            modifier = Modifier.size(52.dp)
        ) {
            Icon(
                imageVector = Icons.Rounded.KeyboardArrowUp,
                contentDescription = "Move Up"
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            FilledTonalIconButton(
                onClick = { onMove(SwipeDirection.LEFT) },
                modifier = Modifier.size(52.dp)
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
                    contentDescription = "Move Left"
                )
            }
            FilledTonalIconButton(
                onClick = { onMove(SwipeDirection.DOWN) },
                modifier = Modifier.size(52.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.KeyboardArrowDown,
                    contentDescription = "Move Down"
                )
            }
            FilledTonalIconButton(
                onClick = { onMove(SwipeDirection.RIGHT) },
                modifier = Modifier.size(52.dp)
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                    contentDescription = "Move Right"
                )
            }
        }
    }
}
