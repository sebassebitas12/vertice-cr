const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProductQuestion = sequelize.define(
  'ProductQuestion',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    product_3d_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    supply_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    question_text: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { len: [5, 600] },
    },
    answer_text: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    answered_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    is_published: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    answered_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'product_questions',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = ProductQuestion;
