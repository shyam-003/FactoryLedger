import React from 'react';

const SummaryCard = ({ title, value, icon: Icon, trend }) => {
  return (
    <div className="bg-card rounded-xl border border-border p-6 flex items-center justify-between transition-all duration-300 hover:shadow-md">
      <div>
        <p className="text-sm font-semibold text-muted-foreground mb-1">{title}</p>
        <h3 className="text-2xl font-bold text-foreground">{value}</h3>
        {trend && (
          <p className={`text-xs mt-2 font-bold ${trend.isPositive ? 'text-success' : 'text-danger'}`}>
            {trend.isPositive ? '↑' : '↓'} {trend.value}
          </p>
        )}
      </div>
      {Icon && (
        <div className="h-12 w-12 bg-primary/10 text-primary rounded-xl flex items-center justify-center border border-primary/10">
          <Icon size={22} />
        </div>
      )}
    </div>
  );
};

export default SummaryCard;
