<p align="center">
  <a href="https://redexters-arcreactor-914.github.io/zomato-eda/"><img src="assets/banner.gif" alt="Oota, the Bangalore food finder: a painted street at dusk with glowing food carts" width="100%"></a>
</p>

<h1 align="center">Oota, a Bangalore food finder</h1>

<p align="center">
  From raw Zomato data to a live website: EDA, a rating prediction model and a hybrid recommender for <b>12,463 restaurants</b>.
</p>

<p align="center">
  <a href="https://redexters-arcreactor-914.github.io/zomato-eda/"><b>Open the live site</b></a> ·
  <a href="#what-i-found">Findings</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#notebooks">Notebooks</a> ·
  <a href="#run-it-yourself">Run it</a>
</p>

---

## What it does

Type a craving in plain words, like `biryani in Koramangala under 600`, and get the best matches, with the reason each one was picked.

![Searching for biryani in Koramangala under 600 rupees](assets/find.png)

- **Find food** by craving, area, cuisine and budget
- **More like this**: name a restaurant you love and get similar ones
- **Areas**: compare neighbourhoods by rating, price and number of places
- **Rate my idea**: describe a new restaurant and the model predicts its rating

![Predicting the rating of a new cafe in Indiranagar](assets/idea.png)

The recommender and the model run fully in the browser, so there is no server. Automated tests check them against the Python results.

## Results

| | Result | Compared with |
|---|---|---|
| **Rating prediction** (tuned Hist Gradient Boosting) | RMSE **0.341**, R² **0.37** | RMSE 0.430 when always guessing the average |
| **Hybrid recommender**, relevance (cuisine overlap) | **0.57** | 0.11 for random picks |
| **Hybrid recommender**, average quality of picks | **3.78** | 3.67 for content-based only |

The model does not use votes, because a new restaurant has none.

## What I found

- **Table booking is the strongest yes-or-no signal.** Places that take bookings are rated about 4.1, the others about 3.6.
- **Expensive places are rated higher, but cheap gems are common.** The average goes from 3.57 (budget) to 4.16 (luxury).
- **Online ordering makes only a small difference:** 3.72 with it, 3.66 without.
- **Popular places are rarely bad.** Votes and rating move together (Spearman 0.70).
- **The raw data hides two traps.** Each restaurant appears about 4 times, and about 24% of restaurants were never rated.

| Table booking and rating | What the rating model relies on |
|---|---|
| ![Rating with and without table booking](plots/rating_vs_book_table.png) | ![Most important features](plots/feature_importance.png) |

## How it works

```mermaid
flowchart LR
  A[Raw data<br/>51,632 rows] --> B[Clean and merge<br/>12,463 restaurants]
  B --> C[Weighted rating]
  B --> D[Tags: cuisine, type,<br/>price, area]
  B --> E[Rating model<br/>for unrated places]
  C --> F[Quality score]
  E --> F
  D --> G[TF-IDF + cosine similarity]
  F --> H[Hybrid ranking]
  G --> H
  H --> I[Website]
```

1. **Weighted rating:** a 4.9 from 5 people should not beat a 4.7 from 5,000. Like IMDB's formula, places with few votes are pulled towards the average.
2. **New restaurants:** unrated places get a predicted rating, so they can be recommended too.
3. **Similarity:** each restaurant becomes a set of tags. TF-IDF gives rare tags more weight, and cosine similarity compares two places.
4. **Hybrid score:** `0.7 × similarity + 0.3 × quality`, so results are relevant and also good.

| Comparing the rating models | Comparing the recommenders |
|---|---|
| ![Model comparison](plots/model_comparison.png) | ![Recommender evaluation](plots/recommender_evaluation.png) |

## Notebooks

| # | Notebook | What it covers |
|---|---|---|
| 1 | [Zomato_EDA](Zomato_EDA.ipynb) | Cleaning, missing values, rating and cost distributions |
| 2 | [Bivariate and multivariate EDA](02_Zomato_EDA_Bivariate_Multivariate.ipynb) | What affects ratings, with statistical tests |
| 3 | [Feature engineering](03_Feature_Engineering.ipynb) | One row per restaurant, weighted rating, tags |
| 4 | [Rating prediction](04_Rating_Prediction_Models.ipynb) | Baseline to tuned gradient boosting, error analysis |
| 5 | [Recommendation system](05_Recommendation_System.ipynb) | Popularity, content-based, hybrid, and evaluation |

<details>
<summary><b>More charts</b></summary>
<br>

**Ratings**

![Rating distribution](plots/rating_distribution_mean_median.png)
![Rating boxplot](plots/rating_boxplot.png)

**Raw and weighted rating**

![Weighted rating](plots/weighted_rating.png)

**Correlation heatmap**

![Correlation heatmap](plots/correlation_heatmap.png)

**Fixing the skewed cost column: log1p, square root and Yeo-Johnson**

![Log1p](plots/log1p_cost_transform.png)
![Square root](plots/sqrt_cost_transform.png)
![Yeo-Johnson](plots/yeojohnson_cost_transform.png)

</details>

## Run it yourself

**Website**

```bash
cd web
npm start   # then open http://localhost:8000
npm test    # checks the browser version against the Python results
```

**Notebooks**

```bash
pip install jupyter pandas numpy matplotlib seaborn scipy scikit-learn
jupyter notebook
```

Notebooks 2 to 5 run with the files in this repo. Only notebook 1 needs the raw file (about 500 MB): download it from [Kaggle](https://www.kaggle.com/datasets/himanshupoddar/zomato-bangalore-restaurants) and put `zomato.csv` in this folder.

| Data file | What's inside |
|---|---|
| `zomato_cleaned.csv` | Cleaned data, 51,632 rows |
| `restaurants_processed.csv` | One row per restaurant with engineered features |
| `restaurants_final.csv` | The above, plus predicted ratings and the final quality score |

## Limitations

- The data was collected around 2019, so prices have changed and some places may have closed.
- There is no user history, so results are not personalised.
- The recommender was evaluated offline, not with real users.

**Next:** use the customer reviews in the raw data, to match places on taste and not only on cuisine.

## Built with

Python, pandas, NumPy, SciPy, scikit-learn, Matplotlib, Seaborn, JavaScript, GitHub Pages

<sub>"Oota" is Kannada for a meal. This is a student project and is not connected to Zomato.</sub>
