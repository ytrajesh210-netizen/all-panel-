package com.pocketdeck.app.ui.screens.game

import kotlin.random.Random

enum class SwipeDirection {
    UP,
    DOWN,
    LEFT,
    RIGHT
}

data class Game2048State(
    val board: List<List<Int>> = emptyBoard(),
    val score: Int = 0,
    val hasWon: Boolean = false,
    val keepPlayingAfterWin: Boolean = false,
    val isGameOver: Boolean = false
) {
    val showWinDialog: Boolean
        get() = hasWon && !keepPlayingAfterWin

    companion object {
        fun emptyBoard(): List<List<Int>> = List(4) { List(4) { 0 } }
    }
}

object Game2048Engine {

    fun createNewGame(random: Random = Random.Default): Game2048State {
        var board = MutableList(4) { MutableList(4) { 0 } }
        board = spawnTile(board, random)
        board = spawnTile(board, random)
        return Game2048State(board = board.map { it.toList() })
    }

    fun move(state: Game2048State, direction: SwipeDirection, random: Random = Random.Default): Game2048State {
        if (state.isGameOver || state.showWinDialog) return state

        val current = state.board.map { it.toMutableList() }.toMutableList()
        var gainedScore = 0
        var moved = false

        when (direction) {
            SwipeDirection.LEFT -> {
                for (r in 0 until 4) {
                    val (merged, points, changed) = slideAndMergeRow(current[r])
                    current[r] = merged.toMutableList()
                    gainedScore += points
                    if (changed) moved = true
                }
            }
            SwipeDirection.RIGHT -> {
                for (r in 0 until 4) {
                    val (merged, points, changed) = slideAndMergeRow(current[r].reversed())
                    current[r] = merged.reversed().toMutableList()
                    gainedScore += points
                    if (changed) moved = true
                }
            }
            SwipeDirection.UP -> {
                for (c in 0 until 4) {
                    val col = (0 until 4).map { r -> current[r][c] }
                    val (merged, points, changed) = slideAndMergeRow(col)
                    for (r in 0 until 4) current[r][c] = merged[r]
                    gainedScore += points
                    if (changed) moved = true
                }
            }
            SwipeDirection.DOWN -> {
                for (c in 0 until 4) {
                    val col = (3 downTo 0).map { r -> current[r][c] }
                    val (merged, points, changed) = slideAndMergeRow(col)
                    val restored = merged.reversed()
                    for (r in 0 until 4) current[r][c] = restored[r]
                    gainedScore += points
                    if (changed) moved = true
                }
            }
        }

        if (!moved) return state

        val withNewTile = spawnTile(current, random).map { it.toList() }
        val reached2048 = withNewTile.any { row -> row.any { it >= 2048 } }
        val newScore = state.score + gainedScore
        val noMovesLeft = !canMove(withNewTile)

        return state.copy(
            board = withNewTile,
            score = newScore,
            hasWon = state.hasWon || reached2048,
            isGameOver = noMovesLeft
        )
    }

    private fun slideAndMergeRow(row: List<Int>): Triple<List<Int>, Int, Boolean> {
        val compact = row.filter { it != 0 }
        val result = mutableListOf<Int>()
        var points = 0
        var i = 0
        while (i < compact.size) {
            if (i + 1 < compact.size && compact[i] == compact[i + 1]) {
                val combined = compact[i] * 2
                result.add(combined)
                points += combined
                i += 2
            } else {
                result.add(compact[i])
                i += 1
            }
        }
        while (result.size < 4) {
            result.add(0)
        }
        val changed = result != row
        return Triple(result, points, changed)
    }

    private fun spawnTile(board: MutableList<MutableList<Int>>, random: Random): MutableList<MutableList<Int>> {
        val emptyCells = buildList {
            for (r in 0 until 4) {
                for (c in 0 until 4) {
                    if (board[r][c] == 0) add(r to c)
                }
            }
        }
        if (emptyCells.isEmpty()) return board
        val (r, c) = emptyCells[random.nextInt(emptyCells.size)]
        board[r][c] = if (random.nextFloat() < 0.9f) 2 else 4
        return board
    }

    private fun canMove(board: List<List<Int>>): Boolean {
        for (r in 0 until 4) {
            for (c in 0 until 4) {
                val value = board[r][c]
                if (value == 0) return true
                if (r + 1 < 4 && board[r + 1][c] == value) return true
                if (c + 1 < 4 && board[r][c + 1] == value) return true
            }
        }
        return false
    }
}
